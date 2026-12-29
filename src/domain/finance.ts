import Decimal from 'decimal.js'
import { days, isEtf, yearAfter, type Day, type Trade } from './model'
export const D = Decimal.clone({ precision: 35 })
export type Flow = { date: Day; money: number }
export function cost(t: Trade) {
  const gross = new D(t.qty).mul(t.price)
  const base = gross.mul('0.001425').mul(t.fixed.discount).div(100).floor().toNumber()
  const fee =
    t.fee ?? (t.regular ? t.fixed.regular : Math.max(base, t.qty % 1000 ? t.fixed.odd : t.fixed.minimum))
  const bond =
    isEtf(t.code) &&
    t.day <= '2036-12-31' &&
    ((t.code.endsWith('B') && t.day >= '2017-01-01') || (t.code.endsWith('D') && t.day >= '2027-01-01'))
  const tax =
    t.tax ??
    (t.side === 'buy' || bond
      ? 0
      : gross
          .mul(isEtf(t.code) ? '0.001' : '0.003')
          .floor()
          .toNumber())
  const cash = t.side === 'buy' ? gross.neg().minus(fee).minus(tax) : gross.minus(fee).minus(tax)
  return {
    gross: gross.toNumber(),
    fee,
    tax,
    cash: cash.toNumber(),
    estimated: t.fee == null || (t.side === 'sell' && t.tax == null),
  }
}
// Solve in log(1+r) coordinates, normalizing exponents to keep short periods stable.
// Separate period return from the annualized display; flag ambiguous roots.
export function returns(raw: Flow[], end: Day) {
  const totals = new Map<string, number>()
  for (const a of raw) totals.set(a.date, (totals.get(a.date) ?? 0) + a.money)
  const list = [...totals].filter(([, v]) => Math.abs(v) > 1e-8).sort(([a], [b]) => a.localeCompare(b))
  const empty = (reason: string) => ({
    period: null as number | null,
    annual: null as number | null,
    reason,
  })
  if (!list.length || list[0][1] >= 0) return empty('缺少期初投入')
  const first = list[0][0]
  const duration = days(first, end)
  if (duration <= 0) return empty('持有未滿一天')
  if (!list.some(([, v]) => v > 0)) return empty('尚無有效收入或估值')
  const terms = list.map(([t, m]) => ({ time: days(first, t) / duration, m }))
  const flips = terms.slice(1).filter((x, i) => Math.sign(x.m) !== Math.sign(terms[i].m)).length
  const npv = (z: number) => {
    const offset = z < 0 ? terms.at(-1)!.time : 0
    let net = 0
    for (const t of terms) net += t.m * Math.exp(-z * (t.time - offset))
    return net
  }
  const roots: number[] = []
  const test = (left: number, right: number) => {
    let a = left,
      b = right,
      y = npv(a)
    if (y === 0) {
      roots.push(a)
      return
    }
    if (Math.sign(y) === Math.sign(npv(b))) return
    for (let i = 0; i < 85; i++) {
      const mid = (a + b) / 2,
        f = npv(mid)
      if (f === 0) {
        a = b = mid
        break
      }
      if (Math.sign(f) === Math.sign(y)) {
        a = mid
        y = f
      } else b = mid
    }
    const root = (a + b) / 2
    if (!roots.some((r) => Math.abs(r - root) < 1e-7)) roots.push(root)
  }
  if (flips === 1) test(-32, 32)
  else {
    // Several changes of sign (e.g. reinvestment) may have multiple solutions.
    for (let i = -256; i < 256 && roots.length < 2; i++) test(i / 16, (i + 1) / 16)
  }
  const uniq = roots.filter((n, i) => !i || Math.abs(n - roots[i - 1]) > 1e-7)
  if (uniq.length !== 1) return empty('沒有唯一有效的報酬率')
  const z = uniq[0],
    annual = yearAfter(first) <= end ? Math.expm1((z * 365) / duration) : null
  if (Math.abs(z) > 14 || (annual != null && !Number.isFinite(annual)))
    return empty('報酬率異常，請檢查紀錄')
  return { period: Math.expm1(z), annual, reason: '' }
}
