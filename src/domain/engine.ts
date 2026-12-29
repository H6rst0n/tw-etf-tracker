import { confirmed } from '../market/feeds'
import { D, cost, returns, type Flow } from './finance'
import {
  type Action,
  type Book,
  type Code,
  type Context,
  type Day,
  type Trade,
  shift,
  sortTrades,
  unpack,
  days,
  priceLabel,
} from './model'

export type Income = {
  action: Action
  original?: Action
  eligible: number
  projected: number
  amount: number
  paid: boolean
  manual: boolean
  pending: boolean
  issue?: string
}
type State = { day: Day; qty: number; basis: number; realized: number; avg: number; pending: number }
type Warning = { day: Day; msg: string; hard: boolean; tradeId?: string }
type Move = Flow & { trade?: Trade; income?: Income }
type Price = { date: Day; close: number; label: string; manual: boolean }
export type Ledger = {
  code: Code
  states: State[]
  transactions: Trade[]
  moves: Move[]
  events: Income[]
  warnings: Warning[]
  prices: Price[]
  missingAverages: Day[]
  actions: Action[]
  start: Day
  source?: Day
  raw: Action[]
}
const initial: State = { day: '', qty: 0, basis: 0, realized: 0, avg: 0, pending: 0 }
export function lastBefore<T>(xs: T[], date: Day, key: (item: T) => Day) {
  let l = 0,
    r = xs.length
  while (l < r) {
    const m = (l + r) >>> 1
    if (key(xs[m]) <= date) l = m + 1
    else r = m
  }
  return l ? xs[l - 1] : undefined
}
export function position(l: Ledger, end: Day) {
  return lastBefore(l.states, end, (s) => s.day) ?? initial
}
export function closeAt(l: Ledger, end: Day) {
  const p = lastBefore(l.prices, end, (q) => q.date)
  if (p && l.missingAverages.some((day) => day > p.date && day <= end)) return null
  if (!p || l.actions.some((a) => a.kind !== 'price' && a.day > p.date && a.day <= end && !a.ignore))
    return null
  return p
}
export function balances(l: Ledger, end: Day) {
  const state = position(l, end),
    price = closeAt(l, end)
  const value = state.qty === 0 ? 0 : price ? new D(state.qty).mul(price.close).toNumber() : null
  return {
    ...state,
    quote: price,
    value,
    unrealized: value == null ? null : new D(value).minus(state.basis).toNumber(),
  }
}
export function createLedger(code: Code, trades: Trade[], corrections: Action[], ctx: Context): Ledger {
  const { today } = ctx
  const raw = [...(ctx.history[code]?.actions ?? []), ...confirmed.filter((a) => a.code === code)]
  const original = new Map(raw.map((a) => [a.id, a]))
  const previous = new Map(original)
  const prices: Record<Day, number> = { ...ctx.history[code]?.prices }
  const manualPrices = new Set<Day>()
  const quote = ctx.market.quotes[code]
  if (quote?.day && quote.price) prices[quote.day] = quote.price
  for (const a of corrections) {
    previous.set(a.id, a)
    if (a.kind === 'price' && !a.ignore && a.rate > 0) {
      prices[a.day] = a.rate
      manualPrices.add(a.day)
    }
  }
  const actions = [...previous.values()]
    .filter((a) => a.kind !== 'price')
    .sort((a, b) => a.day.localeCompare(b.day))
  const warnings: Warning[] = [],
    events: Income[] = [],
    states: State[] = [],
    moves: Move[] = []
  const timeline = new Map<Day, { trades: Trade[]; events: Action[] }>()
  const slot = (d: Day) => {
    if (!timeline.has(d)) timeline.set(d, { trades: [], events: [] })
    return timeline.get(d)!
  }
  for (const t of trades) slot(t.day).trades.push(t)
  for (const a of actions) {
    slot(a.day).events.push(a)
    if (a.kind === 'stock' && a.pay) slot(a.pay)
  }
  const start = trades[0]?.day ?? today
  let qty = 0,
    basis = new D(0),
    realized = new D(0)
  const waiting = new Map<string, { n: number; pay?: Day }>()
  const warn = (day: Day, msg: string, hard = false, tradeId?: string) =>
    warnings.push({ day, msg, hard, tradeId })
  const pending = () => [...waiting.values()].reduce((s, q) => s + q.n, 0)
  for (const day of [...timeline.keys()].sort()) {
    if (day > today) break
    const { trades: ts, events: as } = timeline.get(day)!
    // Freeze eligibility before processing ANY event or trade on this date.
    const eligible = Math.max(0, qty - pending())
    if (as.some((a) => !a.ignore) && [...waiting.values()].some((v) => !v.pay && v.n > 0)) {
      warn(day, '前次配股缺撥入日，請核對後續除權息資格', true)
    }
    for (const [key, r] of waiting) if (r.pay && r.pay <= day) waiting.delete(key)
    for (const a of as) {
      if (!eligible) continue
      const manual = a.origin === '手動',
        org = original.get(a.id)
      const amount = new D(eligible).mul(a.rate).div(a.denominator || 1)
      const projected = amount.floor().toNumber()
      const row: Income = {
        action: a,
        original: org,
        eligible,
        projected,
        amount: a.actual ?? projected,
        paid: !!a.pay && a.pay <= today,
        manual,
        pending: !a.pay || a.pay > today,
      }
      events.push(row)
      if (a.ignore) continue
      if (
        manual &&
        org &&
        ((org.rate > 0 && (org.rate !== a.rate || (org.denominator ?? 1) !== (a.denominator ?? 1))) ||
          (org.pay && org.pay !== a.pay))
      ) {
        warn(day, day + ' 公告與修正不同，已採手動資料')
      }
      if (a.check) {
        warn(day, a.check, true)
        row.issue = a.check
      }
      if (a.kind === 'cash') {
        if (!a.pay) {
          row.issue = '待補入帳日'
          warn(day, '現金股息缺少發放日', true)
        } else if (a.pay <= today) moves.push({ date: a.pay, money: row.amount, income: row })
      } else if (a.kind === 'stock') {
        if (!a.pay) {
          row.issue = '待核對配股率及撥入日'
          warn(day, '股票股利按公告估算，請核對配股率與撥入日')
        }
        // Replay each historical day using shares actually available on that day.
        if (!a.pay || a.pay > day) waiting.set(a.id, { n: row.amount, pay: a.pay })
        qty += row.amount
        if (!amount.isInteger() && a.oddCash == null && a.actual == null) {
          row.issue = '畸零股折現待核對'
          warn(day, row.issue)
        }
      } else if (a.kind === 'split') {
        row.paid = true
        row.pending = false
        if (a.rate <= 0) continue
        if (pending()) warn(day, '分割期間有待撥股數，請核對', true)
        qty = qty - eligible + row.amount
        if (!amount.isInteger()) {
          if (a.oddCash == null) {
            row.issue = '畸零股折現待核對'
            warn(day, row.issue, true)
          }
          // Remove the cost of the fractional entitlement which is cashed out.
          const part = basis.mul(amount.minus(amount.floor())).div(amount)
          basis = basis.minus(part)
          realized = realized.minus(part)
        }
      }
      if ((a.kind === 'stock' || a.kind === 'split') && a.oddCash && a.pay && a.pay <= today)
        moves.push({ date: a.pay, money: a.oddCash, income: row })
      if (a.kind === 'split' && a.oddCash && !a.pay)
        moves.push({ date: day, money: a.oddCash, income: row })
    }
    for (const t of ts.sort(sortTrades)) {
      const { cash } = cost(t)
      if (t.side === 'buy') {
        qty += t.qty
        basis = basis.minus(cash)
      } else {
        if (t.qty > qty) {
          warn(
            day,
            '賣出 ' + t.qty + ' 股超過持股 ' + qty + ' 股，請檢查順序或補登交易、股利與分割',
            true,
            t.id,
          )
          continue
        }
        if (t.qty > qty - pending()) {
          warn(day, '賣出數量包含待撥股票，請核對撥入日', true, t.id)
        }
        const consumed = t.qty === qty ? basis : basis.mul(t.qty).div(qty)
        realized = realized.plus(cash).minus(consumed)
        basis = basis.minus(consumed)
        qty -= t.qty
      }
      moves.push({ date: day, money: cash, trade: t })
    }
    states.push({
      day,
      qty,
      basis: basis.toNumber(),
      realized: realized.toNumber(),
      pending: pending(),
      avg: qty ? basis.div(qty).toNumber() : 0,
    })
  }
  const hist = ctx.history[code]
  if (!ctx.demo) {
    if (!ctx.consent) warn(start, '歷史查詢未啟用，僅依本機資料計算')
    else if (!hist) warn(start, '歷史資料尚未取得', true)
    else {
      for (const s of hist.errors) warn(start, s, !s.includes('查無股利'))
      if (hist.start > start) warn(start, '歷史行情尚未涵蓋最早交易', true)
    }
  }
  const result: Ledger = {
    code,
    states,
    moves: moves.sort((a, b) => a.date.localeCompare(b.date)),
    events,
    warnings,
    actions,
    start,
    raw,
    missingAverages: (hist?.missingAverages ?? []).filter((day) => !prices[day]),
    prices: Object.entries(prices)
      .filter(([d, n]) => n > 0 && d <= today)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, close]) => ({
        date,
        close,
        label: priceLabel(ctx, code, date),
        manual: manualPrices.has(date),
      })),
    transactions: trades,
    source: quote?.day ?? undefined,
  }
  const last = balances(result, today)
  if (last.qty && last.value == null)
    warn(today, '缺少有效行情，請補登' + priceLabel(ctx, code, today), true)
  else if (last.qty && last.quote && days(last.quote.date, today) > 7)
    warn(today, '行情已超過七天，請確認是否停牌')
  return result
}
export function ledgers(book: Book, ctx: Context) {
  const { trades, actions, codes } = unpack(book)
  return codes.map((code) =>
    createLedger(
      code,
      trades.filter((t) => t.code === code),
      actions.filter((a) => a.code === code),
      ctx,
    ),
  )
}
export type Range = { from: Day; to: Day }
const sum = (xs: number[]) => xs.reduce((s, n) => s.add(n), new D(0)).toNumber()
const safeSum = (xs: (number | null)[]) => (xs.some((n) => n === null) ? null : sum(xs as number[]))
export function performance(items: Ledger[], range: Range) {
  const { from, to } = range,
    prior = shift(from, -1)
  const flows: Flow[] = []
  const issues = new Set<string>(),
    notices = new Set<string>()
  const rows = items
    .filter((l) => l.start <= to)
    .map((l) => {
      const open = balances(l, prior),
        end = balances(l, to)
      const m = l.moves.filter((m) => m.date >= from && m.date <= to)
      const active = !!(open.qty || end.qty || m.length)
      const individual = l.warnings.filter((w) => w.day <= to)
      if (active) {
        for (const [value, day] of [
          [open.value, prior],
          [end.value, to],
        ] as const) {
          if (value !== null) continue
          const missing = lastBefore(l.missingAverages, day, (d) => d)
          issues.add(
            l.code +
              (missing
                ? ' 缺少 ' + missing + ' 興櫃日均價，請補登行情'
                : ' 缺少期間行情（' + day + ' 或之前）'),
          )
        }
        for (const w of individual) (w.hard ? issues : notices).add(l.code + ' ' + w.msg)
      }
      if (open.value) flows.push({ date: prior, money: -open.value })
      flows.push(...m)
      if (end.value) flows.push({ date: to, money: end.value })
      const cash = sum(m.filter((v) => v.income?.action.kind === 'cash').map((v) => v.money))
      const odd = sum(m.filter((v) => v.income && v.income.action.kind !== 'cash').map((v) => v.money))
      const shares = sum(
        l.events
          .filter(
            (v) =>
              !v.action.ignore &&
              v.action.kind === 'stock' &&
              v.action.pay &&
              v.action.pay >= from &&
              v.action.pay <= to,
          )
          .map((v) => v.amount),
      )
      const buys = -sum(m.filter((v) => v.trade?.side === 'buy').map((v) => v.money))
      const sales = sum(m.filter((v) => v.trade?.side === 'sell').map((v) => v.money))
      const realized = sum([end.realized, -open.realized, odd])
      const floating =
        open.unrealized == null || end.unrealized == null
          ? null
          : sum([end.unrealized, -open.unrealized])
      const gain = floating == null ? null : sum([floating, realized])
      const profit = gain == null ? null : sum([gain, cash])
      const broken = active && individual.some((w) => w.hard)
      return {
        code: l.code,
        ledger: l,
        active,
        open,
        end,
        realized,
        floating,
        cash,
        shares,
        buys,
        sales,
        odd,
        profit: broken ? null : profit,
        gain: broken ? null : gain,
        broken,
      }
    })
  const incomplete = issues.size > 0
  const profit = incomplete ? null : safeSum(rows.map((r) => r.profit))
  const value = rows.some((r) =>
    r.ledger.warnings.some((w) => w.day <= to && w.hard && (w.tradeId || w.msg.includes('分割'))),
  )
    ? null
    : safeSum(rows.map((r) => r.end.value))
  const first = flows.reduce((d, f) => (f.date < d ? f.date : d), to)
  const last = value ? to : flows.reduce((d, f) => (f.date > d ? f.date : d), first)
  const rates = incomplete ? { annual: null, period: null, reason: '資料待核對' } : returns(flows, last)
  const openValue = safeSum(rows.map((r) => r.open.value))
  return {
    rows,
    openValue,
    value,
    profit,
    incomplete,
    issues: [...issues],
    notices: [...notices],
    first,
    last,
    ...rates,
    realized: sum(rows.map((r) => r.realized)),
    floating: safeSum(rows.map((r) => r.floating)),
    cash: sum(rows.map((r) => r.cash)),
    gain: incomplete ? null : safeSum(rows.map((r) => r.gain)),
    shares: sum(rows.map((r) => r.shares)),
    buys: sum(rows.map((r) => r.buys)),
    sales: sum(rows.map((r) => r.sales)),
    odd: sum(rows.map((r) => r.odd)),
  }
}
export type Report = ReturnType<typeof performance>
export function earliest(items: Ledger[], today: Day) {
  return items.reduce((s, l) => (l.start < s ? l.start : s), today)
}
export function yearly(items: Ledger[], today: Day) {
  const first = earliest(items, today)
  const list = []
  for (let y = +today.slice(0, 4); y >= +first.slice(0, 4); y--) {
    const from = y + '-01-01',
      to = y + '-12-31' > today ? today : y + '-12-31'
    list.push({
      year: y,
      from: first > from ? first : from,
      to,
      report: performance(items, { from, to }),
    })
  }
  return list
}
