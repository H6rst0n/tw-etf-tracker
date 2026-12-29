import { it, expect } from 'vitest'
import { parsePrices, needsHistory } from '../src/market/feeds'
import { createLedger, performance, closeAt } from '../src/domain/engine'
import {
  EMPTY_MARKET,
  defaultFees,
  type Context,
  type Trade,
  type Quote,
  eventKey,
} from '../src/domain/model'
const code = '7100',
  from = '2025-12-29',
  day = '2025-12-30',
  last = '2025-12-31',
  today = '2026-01-02'
const row = (date: string, open: number, close: number, volume = 500) => ({
  stock_id: code,
  date,
  open,
  min: 29,
  max: 31,
  close,
  Trading_Volume: volume,
})
const data = [row(today, 40, 44), row(day, 30.1, 29), row(last, 30.25, 30.9), row(from, 0, 31)]
const trade: Trade = {
  code,
  id: 'trial',
  type: 'trade',
  day: from,
  side: 'buy',
  fixed: defaultFees,
  qty: 1000,
  price: 25,
  fee: 0,
  tax: 0,
  order: 1,
}
it('興櫃按次一交易日的前日均價，轉板後才取收盤價', () => {
  const parsed = parsePrices(code, data, today, last)
  expect(parsed).toEqual({
    prices: { [from]: 30.1, [day]: 30.25, [today]: 44 },
    missingAverages: [last],
  })
  const ctx: Context = {
    today,
    consent: true,
    market: EMPTY_MARKET,
    history: {
      [code]: { code, actions: [], at: 1, errors: [], start: from, emergingThrough: last, ...parsed },
    },
  }
  const l = createLedger(code, [trade], [], ctx)
  expect(closeAt(l, day)).toMatchObject({ date: day, close: 30.25, label: '興櫃日均價' })
  expect(closeAt(l, last)).toBeNull()
  expect(closeAt(l, today)).toMatchObject({ date: today, close: 44, label: '收盤價' })
  expect(performance([l], { from, to: today }).profit).toEqual(19000)
  expect(performance([l], { from, to: last }).issues[0]).toContain(last)
  const fixed = createLedger(
    code,
    [trade],
    [
      {
        code,
        type: 'event',
        kind: 'price',
        origin: '手動',
        id: eventKey(code, 'price', last),
        day: last,
        rate: 30.5,
      },
    ],
    ctx,
  )
  expect(closeAt(fixed, last)).toMatchObject({ manual: true, label: '興櫃日均價', close: 30.5 })
  expect(performance([fixed], { from, to: last }).profit).toEqual(5500)
  expect(performance([fixed], { from: '2026-01-01', to: today }).profit).toEqual(13500)
})
it('興櫃公告日均價優先，無成交日沿用原日期，超出當日高低範圍的前日均價不採用', () => {
  const q: Quote = { code, day: today, name: '測試', exchange: '興櫃', price: 29.87 }
  const parsed = parsePrices(
    code,
    [row(from, 0, 31), row(day, 60, 30), row(last, 29.55, 0, 0), row(today, 29.55, 30)],
    today,
    today,
    undefined,
    q,
  )
  expect(parsed).toEqual({ prices: { [day]: 29.55, [today]: 29.87 }, missingAverages: [from] })
  const ctx: Context = {
    today,
    consent: true,
    market: { ...EMPTY_MARKET, quotes: { [code]: q } },
    history: {
      [code]: { code, actions: [], at: 1, errors: [], start: from, emergingThrough: today, ...parsed },
    },
  }
  const l = createLedger(code, [trade], [], ctx)
  expect(closeAt(l, last)).toMatchObject({ date: day, close: 29.55 })
  expect(performance([l], { from, to: today }).value).toEqual(29870)
})
it('早上開啟後要在台北盤後再次更新，不重複查詢同一批資料', () => {
  const row = {
    code: '0050',
    actions: [],
    prices: {},
    at: Date.parse('2026-02-03T08:01:00+08:00'),
    start: '2025-01-01',
    errors: [],
  }
  const now = Date.parse('2026-02-03T18:10:00+08:00')
  expect(needsHistory(row, '2026-01-01', now)).toBe(true)
  expect(needsHistory({ ...row, at: now - 60000 }, '2026-01-01', now)).toBe(false)
})
