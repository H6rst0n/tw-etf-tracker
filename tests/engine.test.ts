import { expect, it, describe } from 'vitest'
import { performance, createLedger, yearly, position } from '../src/domain/engine'
import { returns, cost } from '../src/domain/finance'
import {
  type Day,
  type Trade,
  type Context,
  type Action,
  defaultFees,
  eventKey,
  EMPTY_MARKET,
} from '../src/domain/model'
import { parseActions } from '../src/market/feeds'
const code = '00878',
  today = '2026-12-29',
  start = '2025-01-02'
const ctx: Context = { today, consent: false, market: EMPTY_MARKET, history: {} }
let n = 0
function tx(qty = 1000, price = 30, day = start, fee = 0, tax = 0, symbol = code): Trade {
  return {
    code: symbol,
    type: 'trade',
    id: 'tr' + ++n,
    fixed: defaultFees,
    day,
    side: qty > 0 ? 'buy' : 'sell',
    qty: Math.abs(qty),
    price,
    fee,
    tax,
    order: n,
  }
}
function event(
  kind: Action['kind'],
  rate: number,
  day: Day,
  pay?: Day,
  extra?: Partial<Action>,
): Action {
  return { code, type: 'event', kind, id: eventKey(code, kind, day), day, pay, rate, ...extra }
}
const price = (p: number, d = today) => event('price', p, d)
function calc(t: Trade[], e: Action[], from = start, to = today) {
  return performance([createLedger(t[0].code, t, e, ctx)], { from, to })
}
describe('持股與損益', () => {
  it('驗收案例與修正', () => {
    const t = [tx(1000, 30, start, 30), tx(-400, 32, '2025-02-05', 8, 12)]
    const a = event('cash', 1, '2025-02-05', '2025-03-10')
    const r = calc(t, [a, price(31)])
    expect(r).toMatchObject({
      value: 18600,
      realized: 768,
      floating: 582,
      cash: 1000,
      profit: 2350,
      gain: 1350,
    })
    expect(calc(t, [a, { ...a, actual: 990 }, price(31)]).profit).toBe(2340)
  })
  it('移動平均成本與清倉重買', () => {
    const t = [tx(), tx(500, 36), tx(-500, 35)]
    expect(calc(t, [price(32)]).rows[0]).toMatchObject({
      end: { qty: 1000, avg: 32, basis: 32000 },
      realized: 1500,
    })
    expect(calc([...t, tx(-1000, 34), tx(100, 20)], [price(21)])).toMatchObject({
      profit: 3600,
      realized: 3500,
    })
  })
  it('同一天賣出有息，買入沒有，跨年只算入帳年度', () => {
    const t = [tx(), tx(-1000, 31, '2025-12-31')]
    const a = event('cash', 1.5, '2025-12-31', '2026-01-10', { actual: 1490 })
    const l = createLedger(code, t, [a], ctx)
    const [b, c] = yearly([l], today)
    expect(c.report.cash).toBe(0)
    expect(b.report).toMatchObject({ cash: 1490, annual: null, period: null, profit: 1490 })
    expect(calc([tx(1000, 30, a.day)], [a, price(35)]).cash).toBe(0)
  })
  it('配股只增加股數，後續賣出仍可核對', () => {
    const a = event('stock', 0.1, '2025-02-10', '2025-03-10')
    const r = calc([tx(1000, 33), tx(-100, 32, '2025-04-01')], [a, price(31)])
    expect(r).toMatchObject({ realized: 200, shares: 100, floating: 1000, profit: 1200 })
    expect(r.rows[0].end.avg).toBe(30)
  })
  it('已撥入的歷史配股不能溯及計入撥入前的配息資格或可賣股數', () => {
    const a = event('stock', 0.1, '2025-02-10', '2025-03-10')
    const l = createLedger(
      code,
      [tx()],
      [
        a,
        event('cash', 1, '2025-02-25', '2025-03-12'),
        event('cash', 1, '2025-03-10', '2025-03-19'),
        event('cash', 1, '2025-03-11', '2025-03-22'),
        price(29),
      ],
      ctx,
    )
    expect(position(l, '2025-03-02')).toMatchObject({ qty: 1100, pending: 100 })
    expect(position(l, '2025-03-10')).toMatchObject({ qty: 1100, pending: 0 })
    expect(l.events.filter((i) => i.action.kind === 'cash').map((i) => i.eligible)).toEqual([
      1000, 1000, 1100,
    ])
    expect(calc([tx(), tx(-1100, 31, '2025-02-13')], [a, price(31)]).issues.join(' ')).toContain('待撥')
    expect(calc([tx(), tx(-1100, 31, '2025-03-10')], [a, price(31)]).profit).toBe(4100)
  })
  it('同日公告回補不會覆蓋手動修正或重複入帳', () => {
    const original = event('cash', 1, '2025-03-02', '2025-03-30')
    const a: Action = { ...original, rate: 1.2, origin: '手動' }
    const l = createLedger(code, [tx()], [a, price(31)], {
      ...ctx,
      history: { [code]: { code, at: 1, prices: {}, actions: [original], errors: [], start } },
    })
    const r = performance([l], { from: start, to: today })
    expect(r.cash).toBe(1200)
    expect(l.events).toHaveLength(1)
    expect(l.events[0].original).toEqual(original)
    expect(r.notices.join(' ')).toContain('已採手動')
  })
  it('分割調整與反分割折現', () => {
    const r = calc([tx(1000, 160, start, 0, 0, '0050')], [price(40)])
    expect(r.rows[0].end).toMatchObject({ avg: 40, qty: 4000, basis: 160000 })
    expect(r.profit).toBe(0)
    const a = event('split', 1, '2025-04-01', undefined, { denominator: 7, oddCash: 6 })
    const rev = calc([tx(10, 2)], [a, price(14)])
    expect(rev.profit).toBeCloseTo(0)
    expect(rev.rows[0].end.qty).toBe(1)
  })
  it('區間損益只採該期間變動', () => {
    const r = calc(
      [tx(), tx(-400, 32, '2026-03-01')],
      [price(31, '2025-12-31'), price(35)],
      '2026-01-01',
    )
    expect(r.profit).toBe(2800)
  })
  it('拒絕超賣，缺報價不能當作零', () => {
    expect(calc([tx(), tx(-1200)], [price(80)]).profit).toBeNull()
    expect(calc([tx()], [])).toMatchObject({ profit: null, value: null, incomplete: true })
  })
  it('稅費選填、折扣、零股、債券 ETF、定期定額', () => {
    const s = { ...tx(-1000, 60), fee: undefined, tax: undefined }
    expect(cost(s)).toMatchObject({ fee: 85, tax: 60 })
    expect(cost({ ...s, code: '2330' }).tax).toBe(180)
    expect(cost({ ...s, code: '00679B' }).tax).toBe(0)
    expect(cost({ ...s, regular: true }).fee).toBe(1)
    expect(cost({ ...s, fee: 0, tax: 0 })).toMatchObject({ fee: 0, tax: 0, estimated: false })
  })
})
describe('期間與年化', () => {
  const flow = (date: string, money: number) => ({ date, money })
  it('單筆投入、30 天與周年', () => {
    expect(
      returns([flow('2025-01-01', -100000), flow('2025-01-31', 102000)], '2025-01-31').annual,
    ).toBeNull()
    expect(
      returns([flow('2025-01-01', -100000), flow('2025-01-31', 102000)], '2025-01-31').period,
    ).toBeCloseTo(0.02, 8)
    expect(
      returns([flow('2025-01-01', -100), flow('2026-01-01', 110)], '2026-01-01').annual,
    ).toBeCloseTo(0.1, 8)
  })
  it('分年加碼', () => {
    const f = [flow('2025-01-01', -100000), flow('2026-01-01', -100000), flow('2027-01-01', 231000)]
    expect(returns(f, '2027-01-01').annual).toBeCloseTo(0.1, 8)
    expect(returns(f, '2027-01-01').period).toBeCloseTo(0.21, 8)
  })
  it('XIRR 官方範例及跨閏年', () => {
    const f = [
      flow('2008-01-01', -10000),
      flow('2008-03-01', 2750),
      flow('2008-10-30', 4250),
      flow('2009-02-15', 3250),
      flow('2009-04-01', 2750),
    ]
    expect(returns(f, '2009-04-01').annual).toBeCloseTo(0.373362535, 6)
  })
  it('兩解時不顯示虛假的報酬率', () => {
    const f = [flow('2025-01-01', -100), flow('2026-01-01', 230), flow('2027-01-01', -132)]
    expect(returns(f, '2027-01-01').period).toBeNull()
  })
})
it('轉換跨年法定盈餘公積股息、去重', () => {
  const d = {
    stock_id: '6488',
    date: '2026-01-07',
    CashStatutorySurplus: 2,
    CashExDividendTradingDate: '2025-12-31',
    CashDividendPaymentDate: '2026-01-30',
  }
  expect(parseActions('6488', [d, d], []).actions).toMatchObject([
    { kind: 'cash', rate: 2, day: '2025-12-31', pay: '2026-01-30' },
  ])
})
