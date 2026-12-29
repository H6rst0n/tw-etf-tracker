import {
  type Market,
  type Action,
  type History,
  type Day,
  validDay,
  validCode,
  eventKey,
  todayTW,
  days,
  isEtf,
  type Quote,
} from '../domain/model'
import { D } from '../domain/finance'

export const license = 'https://data.gov.tw/license'
export function parseMarket(data: any): Market {
  if (!data || !validDay(data.twse?.date) || !validDay(data.tpex?.date)) throw Error('讀取行情失敗')
  const result: Market = { quotes: {}, twse: data.twse.date, tpex: data.tpex.date }
  if (validDay(data.esb?.date)) result.esb = data.esb.date
  for (const m of ['twse', 'tpex', 'esb'] as const) {
    if (m === 'esb' && !result.esb) continue
    for (const [code, row] of Object.entries(data[m].rows) as [
      string,
      [string, number | null, Day | null],
    ][]) {
      if (!validCode(code) || !Array.isArray(row) || typeof row[0] !== 'string') continue
      // During a board transfer the older feed may still report the same identifier.
      const current = result.quotes[code]
      if (current && data[m].date <= (current.exchange === '上市' ? result.twse : result.tpex)) continue
      const [name, price, day] = row
      result.quotes[code] = {
        code,
        name,
        price: price && price > 0 ? price : null,
        day: validDay(day) ? day : null,
        exchange: m === 'twse' ? '上市' : m === 'tpex' ? '上櫃' : '興櫃',
      }
    }
  }
  return result
}
export async function getMarket() {
  const r = await fetch('./market.json', { cache: 'no-cache', signal: AbortSignal.timeout(16000) })
  if (!r.ok) throw Error('讀取行情失敗')
  return parseMarket(await r.json())
}
// Published exchange ratios are authoritative; rounded reference prices aren't share ratios.
const splits: [string, Day, number, number, string][] = [
  [
    '0050',
    '2025-06-18',
    4,
    1,
    'https://www.twse.com.tw/staticFiles/news/news/tsecnews/8a8216d696b406fc0196ce27c2e90063.pdf',
  ],
  [
    '0052',
    '2025-11-26',
    7,
    1,
    'https://www.twse.com.tw/zh/ETFortune/announcement?company=A00010&date=20251125&fund=0052&seq=1&type=other',
  ],
  [
    '00632R',
    '2024-12-11',
    1,
    7,
    'https://wwwc.twse.com.tw/staticFiles/news/news/tsecnews/8a8216d69236c2e30193006d16840395.pdf',
  ],
  [
    '00663L',
    '2025-06-11',
    7,
    1,
    'https://www.twse.com.tw/staticFiles/news/news/tsecnews/8a8216d6969512ca0196aa5466050041.pdf',
  ],
  [
    '00631L',
    '2026-03-31',
    22,
    1,
    'https://wwwc.twse.com.tw/zh/announcement/announcement/detail.html?DDAF73A312F711F199A2F6A8670AFEDB=',
  ],
]
export const confirmed: Action[] = splits.map(([code, day, rate, denominator, source]) => ({
  type: 'event',
  kind: 'split',
  code,
  id: eventKey(code, 'split', day),
  day,
  rate,
  denominator,
  origin: '已核對公告',
  source,
}))
type Row = Record<string, unknown>
const value = (x: unknown) => (Number.isFinite(Number(x)) ? Number(x) : 0)
export function parseActions(code: string, div: Row[], split: Row[]) {
  const result = new Map<string, Action>()
  const errors = new Set<string>()
  function add(a: Action) {
    const old = result.get(a.id)
    if (old) {
      if (old.rate !== a.rate || old.pay !== a.pay) a.check = '同日公告內容不同，請核對'
      else return
    }
    result.set(a.id, a)
  }
  for (const r of div) {
    if (String(r.stock_id) !== code) continue
    const cash = new D(value(r.CashEarningsDistribution)).plus(value(r.CashStatutorySurplus)).toNumber()
    const stock = new D(value(r.StockEarningsDistribution))
      .plus(value(r.StockStatutorySurplus))
      .toNumber()
    for (const kind of ['cash', 'stock'] as const) {
      const isCash = kind === 'cash'
      if ((isCash ? cash : stock) <= 0) continue
      const day = isCash ? r.CashExDividendTradingDate : r.StockExDividendTradingDate
      if (!validDay(day)) {
        errors.add('部分股利缺少除權息日，請核對公告')
        continue
      }
      const pay = isCash ? r.CashDividendPaymentDate : r.StockDividendPaymentDate
      const a: Action = {
        type: 'event',
        code,
        id: eventKey(code, kind, day),
        kind,
        day,
        origin: 'FinMind',
        rate: isCash ? cash : new D(stock).div(10).toNumber(),
        pay: validDay(pay) && pay >= day ? pay : undefined,
      }
      if (!isCash) a.note = '股票股利按每股面額 10 元估算，請依公告核對配股率與撥入日。'
      add(a)
    }
  }
  for (const row of split) {
    if (row.stock_id !== code || !validDay(row.date)) continue
    const k = eventKey(code, 'split', row.date)
    if (confirmed.some((s) => s.id === k)) continue
    add({
      type: 'event',
      code,
      id: k,
      kind: 'split',
      day: row.date,
      rate: 0,
      origin: 'FinMind',
      check: '請依公告補上分割比例',
    })
  }
  return { actions: [...result.values()], errors: [...errors] }
}
const endpoint = 'https://api.finmindtrade.com/api/v4/data'
const names = ['TaiwanStockDividend', 'TaiwanStockSplitPrice', 'TaiwanStockPrice']
let lastStart = 0
let blockedUntil = 0
const priceVersion = 2
async function query(params: URLSearchParams, signal: AbortSignal): Promise<Row[]> {
  signal.throwIfAborted()
  if (Date.now() < blockedUntil) throw Error('達查詢上限，稍後重試')
  const wait = Math.max(lastStart + 320 - Date.now(), 0)
  lastStart = Date.now() + wait
  if (wait) await new Promise((r) => setTimeout(r, wait))
  signal.throwIfAborted()
  const r = await fetch(endpoint + '?' + params, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  })
  if (r.status === 429 || r.status === 402) {
    blockedUntil = Date.now() + 3600000
    throw Error('達查詢上限')
  }
  if (!r.ok) throw Error('HTTP ' + r.status)
  const body = await r.json()
  if (body.status !== 200 || !Array.isArray(body.data)) throw Error('資料格式異常')
  return body.data
}
let marketTypes: { date: Day; through: Map<string, Day> } | undefined
// TaiwanStockInfo retains the last emerging-market date after a listing or OTC transfer.
async function emergingEnd(code: string, signal: AbortSignal, date: Day) {
  if (isEtf(code)) return undefined
  if (marketTypes?.date !== date) {
    const all = await query(new URLSearchParams({ dataset: 'TaiwanStockInfo' }), signal)
    const through = new Map<string, Day>()
    for (const row of all) {
      if (row.type !== 'emerging' || !validCode(row.stock_id) || !validDay(row.date)) continue
      if ((through.get(row.stock_id) || '') < row.date) through.set(row.stock_id, row.date)
    }
    if (!through.size) throw Error('市場別資料異常')
    marketTypes = { date, through }
  }
  return marketTypes.through.get(code)
}
export function parsePrices(
  code: string,
  rows: Row[],
  date: Day,
  through: Day | undefined,
  old?: History,
  quote?: Quote,
) {
  const prices: Record<Day, number> = { ...old?.prices }
  const missing = new Set(old?.missingAverages)
  const data = rows
    .filter(
      (r): r is Row & { date: string } => r.stock_id === code && validDay(r.date) && r.date <= date,
    )
    .sort((a, b) => a.date.localeCompare(b.date))
  for (const [i, r] of data.entries()) {
    if (!through || r.date > through) {
      if (value(r.close) > 0) prices[r.date] = value(r.close)
      continue
    }
    // Emerging shares have no close. The next emerging-market row's "open"
    // records the previous volume-weighted average, never the last trade.
    if (value(r.Trading_Volume) <= 0) continue
    const next = data[i + 1]
    const mean = next && next.date > r.date && next.date <= through ? value(next.open) : 0
    const high = value(r.max),
      low = value(r.min)
    if (mean > 0 && high > 0 && low > 0 && mean >= low - 0.005 && mean <= high + 0.005) {
      prices[r.date] = mean
      missing.delete(r.date)
    } else if (!prices[r.date]) missing.add(r.date)
  }
  if (quote?.day && quote.price && quote.exchange === '興櫃') {
    prices[quote.day] = quote.price
    missing.delete(quote.day)
  }
  return { prices, missingAverages: [...missing].sort() }
}
export async function fetchHistory(
  code: string,
  old: History | undefined,
  signal: AbortSignal,
  from: Day,
  quote?: Quote,
): Promise<History> {
  if (!validCode(code) || !validDay(from)) throw Error('查詢條件錯誤')
  const date = todayTW()
  // Older snapshots used the "close" field unconditionally. Rebuild their price history.
  if (old && old.priceVersion !== priceVersion && !isEtf(code))
    old = { ...old, prices: {}, missingAverages: [] }
  // Always use calendar blocks instead of a client's actual trade dates.
  const start = Math.max(1992, Number(from.slice(0, 4)) - 1) + '-01-01'
  const priceStart =
    old && Object.keys(old.prices).length && old.start <= start
      ? Math.max(+old.start.slice(0, 4), +date.slice(0, 4) - 1) + '-01-01'
      : start
  const failed: string[] = []
  let through = old?.emergingThrough
  try {
    through = quote?.exchange === '興櫃' ? date : await emergingEnd(code, signal, date)
  } catch {
    signal.throwIfAborted()
    failed.push('歷史市場別未確認，請稍後重試')
  }
  const sets: Row[][] = []
  for (const [i, dataset] of names.entries()) {
    try {
      const params = new URLSearchParams({
        dataset,
        data_id: code,
        start_date: i === 2 ? priceStart : '2005-05-01',
      })
      sets.push(await query(params, signal))
    } catch (e) {
      signal.throwIfAborted()
      failed.push(
        ['股利', '分割', '歷史股價'][i] + '未更新' + (Date.now() < blockedUntil ? '（流量限制）' : ''),
      )
      sets.push([])
    }
  }
  const { actions, errors } = parseActions(code, sets[0], sets[1])
  for (const a of old?.actions ?? []) {
    if (!actions.some((n) => n.id === a.id)) {
      const missing = sets[a.kind === 'split' ? 1 : 0].length === 0
      actions.push({ ...a, check: missing ? a.check : '來源變動，請確認此事件是否仍有效' })
      if (missing && !failed.length) errors.push('查詢結果為空，沿用快取')
    }
  }
  const { prices, missingAverages } = parsePrices(
    code,
    failed.some((s) => s.includes('市場別')) ? [] : sets[2],
    date,
    through,
    old,
    quote,
  )
  if (!sets[2].length && !failed.length) failed.push('此期間無成交行情')
  if (sets[0].length === 0 && !failed.length) errors.push('查無股利公告，請確認資料範圍')
  if (from < '2005-05-01') errors.push('2005/05 前股利需補登')
  return {
    code,
    at: Date.now(),
    start:
      failed.some((s) => s.includes('歷史股價')) && old
        ? old.start
        : old && old.start < start
          ? old.start
          : start,
    prices,
    priceVersion,
    emergingThrough: through,
    missingAverages,
    actions,
    errors: [...new Set([...failed, ...errors])],
  }
}
export function needsHistory(h: History | undefined, start: Day, now = Date.now()) {
  if (!h || (!isEtf(h.code) && h.priceVersion !== priceVersion) || h.start > start) return true
  const stamp = (t: number) => new Date(t + 8 * 3600000).toISOString()
  const last = stamp(h.at),
    current = stamp(now)
  // A page opened before the close must recheck after that day's publications.
  return (
    days(last.slice(0, 10), current.slice(0, 10)) > 0 ||
    (last.slice(11, 16) < '18:00' && current.slice(11, 16) >= '18:00') ||
    ((h.errors || []).some((s) => !s.includes('查無股利') && !s.startsWith('2005/05')) &&
      now - h.at > 3600000)
  )
}
