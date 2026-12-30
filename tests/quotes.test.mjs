import { it, expect, vi } from 'vitest'
import { dateROC, downloadFeed, latestFinalDay, parseFeed, validMarket } from '../scripts/quotes.mjs'
import { readFileSync } from 'node:fs'
import { parseMarket } from '../src/market/feeds'

const today = new Date('2026-02-19T10:17:00Z')
function rows(day = '1150218', first = '11.20', close = '收盤價', count = 901) {
  return [
    '日期,股票代號,股票名稱,' + close,
    ...Array.from({ length: count }, (_, i) =>
      [day, 1100 + i, '測試標的', i === 0 ? first : '32.01'].join(','),
    ),
  ].join('\n')
}
it('validates all three bundled markets', () => {
  const raw = JSON.parse(readFileSync('public/market.json', 'utf8'))
  expect(validMarket('twse', raw.twse)).toBe(true)
  expect(validMarket('tpex', raw.tpex)).toBe(true)
  expect(validMarket('esb', raw.esb)).toBe(true)
  const m = parseMarket(raw)
  expect(m.quotes['2330'].exchange).toBe('上市')
  expect(m.quotes['0050'].exchange).toBe('上市')
  expect(m.quotes['6488'].exchange).toBe('上櫃')
  expect(m.quotes['00679B'].exchange).toBe('上櫃')
  expect(m.quotes[Object.keys(raw.esb.rows)[0]].exchange).toBe('興櫃')
})
it('uses the post-market weighted average, rejects intraday feeds and does not fabricate prices', () => {
  const esb = (day = '1150218', time = '163005', avg = '25.67', volume = '321') =>
    [
      '資料日期,資料時間,代號,名稱,日均價,成交,成交量',
      ...Array.from({ length: 250 }, (_, i) =>
        [day, time, 7100 + i, '測試', i === 0 ? avg : '12.10', '27.90', i === 0 ? volume : '200'].join(
          ',',
        ),
      ),
    ].join('\n')
  const first = parseFeed('esb', esb(), null, today)
  expect(validMarket('esb', first, today)).toBe(true)
  expect(first.rows['7100']).toEqual(['測試', 25.67, '2026-02-18'])
  const halted = esb('1150219', '163000', '25.99', '0')
  expect(parseFeed('esb', halted, first, today).rows['7100']).toEqual(first.rows['7100'])
  expect(parseFeed('esb', halted, null, today).rows['7100']).toEqual(['測試', null, null])
  expect(() => parseFeed('esb', esb('1150219', '112000'), first, today)).toThrow()
  expect(() => parseFeed('esb', esb().replace('日均價', '報賣價'), null, today)).toThrow()
})
it('uses the latest market during a transfer without counting a code twice', () => {
  const listed = { date: '2026-02-18', rows: { 7100: ['甲', 22, '2026-02-18'] } }
  const esb = { date: '2026-02-17', rows: { 7100: ['甲', 20, '2026-02-17'] } }
  const m = parseMarket({ twse: listed, tpex: { date: listed.date, rows: {} }, esb })
  expect(m.quotes['7100']).toMatchObject({ exchange: '上市', price: 22 })
  expect(Object.keys(m.quotes)).toHaveLength(1)
})
it('normalizes ROC dates and preserves the last actual price during halts', () => {
  expect(dateROC('115/02/18')).toBe('2026-02-18')
  expect(() => dateROC('1150229')).toThrow()
  const a = parseFeed('twse', rows(), null, today)
  const b = parseFeed('twse', rows('1150219', '--'), a, today)
  expect(b.date).toEqual('2026-02-19')
  expect(b.rows['1100']).toEqual(['測試標的', 11.2, '2026-02-18'])
  expect(validMarket('twse', b, today)).toBe(true)
  expect(parseFeed('tpex', rows('1150219', '0', '收盤'), null, today).rows['1100'][1]).toBeNull()
})
it('rejects stale, malformed, incomplete and future feeds', () => {
  const baseline = parseFeed('twse', rows(), null, today)
  for (const data of [
    rows('1150220'),
    rows('1150217'),
    rows('1150219', '2', '最高價'),
    rows('1150219', '--', '收盤價', 50),
    rows().replace('1101,', '1100,'),
    rows().replace('1150218', '1150219'),
  ]) {
    expect(() => parseFeed('twse', data, baseline, today)).toThrow()
  }
  expect(
    validMarket(
      'twse',
      { ...baseline, rows: { ...baseline.rows, 1101: ['a', -1, '2026-02-18'] } },
      today,
    ),
  ).toBe(false)
})
it('uses the actual Taipei publication window even for delayed and overnight schedules', () => {
  const before = new Date('2026-02-19T08:29:59Z')
  const after = new Date('2026-02-19T08:30:00Z')
  expect(latestFinalDay(before)).toBe('2026-02-18')
  expect(latestFinalDay(after)).toBe('2026-02-19')
  expect(latestFinalDay(new Date('2026-02-19T18:45:00Z'))).toBe('2026-02-19')
  expect(latestFinalDay(new Date('2027-01-01T02:00:00+08:00'))).toBe('2026-12-31')
  for (const [source, column] of [
    ['twse', '收盤價'],
    ['tpex', '收盤'],
  ]) {
    const previous = parseFeed(source, rows('1150218', '16', column), null, before)
    const current = rows('1150219', '19', column)
    expect(() => parseFeed(source, current, previous, before)).toThrow(/盤後確認時間/)
    expect(parseFeed(source, current, previous, after).date).toBe('2026-02-19')
  }
})
it('retries a transient feed failure once and does not retry a rate limit or an access denial', async () => {
  for (const status of [0, 408, 503]) {
    const request = vi.fn()
    const pause = vi.fn()
    if (!status) request.mockRejectedValueOnce(new TypeError('fetch failed'))
    else request.mockResolvedValueOnce(new Response('', { status }))
    request.mockResolvedValueOnce(new Response('csv'))
    expect(await downloadFeed('https://example.invalid', request, pause)).toBe('csv')
    expect(request).toHaveBeenCalledTimes(2)
    expect(pause).toHaveBeenCalledWith(2000)
  }
  for (const status of [403, 404, 429, 503]) {
    const request = vi.fn(async () => new Response('', { status }))
    const pause = vi.fn()
    await expect(downloadFeed('https://example.invalid', request, pause)).rejects.toThrow(
      'HTTP ' + status,
    )
    expect(request).toHaveBeenCalledTimes(status === 503 ? 2 : 1)
    expect(pause).toHaveBeenCalledTimes(status === 503 ? 1 : 0)
  }
})
