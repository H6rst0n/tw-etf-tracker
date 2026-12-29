import 'fake-indexeddb/auto'
import { it, expect } from 'vitest'
import { blank, defaultFees, unpack, validCode, type Trade, type Market } from '../src/domain/model'
import {
  compare,
  resolve,
  parseBook,
  replace,
  previewBackup,
  signature,
  checkEntry,
} from '../src/storage/book'
import { read, save, db } from '../src/storage/db'
import { parseTable, convert } from '../src/storage/import'
const trade: Trade = {
  id: 'aa',
  side: 'buy',
  code: '0050',
  qty: 1200,
  price: 167.8,
  order: 1,
  type: 'trade',
  day: '2024-05-01',
  fixed: defaultFees,
}
const initial = replace(blank(), [trade])
it('merges different records, ignores retransmits and respects an older deletion', () => {
  const one = replace(initial, [{ ...trade, id: 'second', qty: 15 }])
  const two = replace(initial, [], ['aa'])
  const p = compare(one, two, true)
  expect(p.conflicts).toHaveLength(0)
  const merged = resolve(p)
  expect(unpack(merged).trades.map((t) => t.qty)).toEqual([15])
  expect(signature(resolve(compare(merged, one, true)))).toBe(signature(merged))
  expect(signature(resolve(compare(merged, two, true)))).toBe(signature(merged))
})
it('asks for a decision on divergent edits and preserves the resolution against both histories', () => {
  const a = replace(initial, [{ ...trade, qty: 2500 }])
  const b = replace(initial, [{ ...trade, qty: 2300 }])
  const p = compare(a, b)
  expect(p.conflicts).toHaveLength(1)
  expect(() => resolve(p)).toThrow()
  const merged = resolve(p, { aa: 'remote' })
  expect(unpack(merged).trades[0].qty).toBe(2300)
  for (const old of [a, b]) expect(compare(merged, old).conflicts).toHaveLength(0)
})
it('does not silently drop legitimate identical fills', () => {
  const alt = replace(blank(), [{ ...trade, id: 'bb' }])
  const p = compare(initial, alt, true)
  expect(p.conflicts[0].duplicate).toBe(true)
  const one = resolve(p, { bb: 'local' })
  expect(unpack(one).trades).toHaveLength(1)
  expect(unpack(resolve(compare(one, alt, true))).trades).toHaveLength(1)
  expect(unpack(resolve(p, { bb: 'both' })).trades).toHaveLength(2)
})
it('recover a deletion and an overwritten local value from dated backups', () => {
  const dropped = replace(initial, [], ['aa'])
  const p = previewBackup(dropped, initial)
  expect(p.conflicts).toHaveLength(1)
  const recovered = resolve(p, { aa: 'remote' })
  expect(unpack(recovered).trades[0]).toEqual(trade)
  expect(unpack(resolve(compare(recovered, dropped))).trades).toHaveLength(1)
  const changed = replace(initial, [{ ...trade, qty: 5 }])
  const p2 = previewBackup(changed, initial)
  expect(unpack(resolve(p2, { aa: 'local' })).trades[0].qty).toEqual(5)
  expect(unpack(resolve(p2, { aa: 'remote' })).trades[0].qty).toEqual(1200)
})
it('only accepts known formats and keys in backups', () => {
  const source = { ...initial, access_token: 'never', prices: {}, secrets: {}, history: {} }
  expect(parseBook(source)).toEqual(initial)
  expect(() => parseBook({ format: 5, records: [] })).toThrow()
  expect(() => parseBook({ ...initial, records: [...initial.records, ...initial.records] })).toThrow()
  expect(() =>
    parseBook({ ...initial, records: [{ ...initial.records[0], data: { ...trade, qty: -2 } }] }),
  ).toThrow()
  expect(checkEntry({ ...trade, order: 1.5 })).not.toEqual('')
  expect(checkEntry({ ...trade, price: NaN })).not.toEqual('')
  expect(validCode('0050')).toBe(true)
  expect(validCode('00679B')).toBe(true)
  expect(validCode('2330')).toBe(true)
  expect(validCode('50')).toBe(false)
})
it('keeps local scopes independent, detects stale tab writes and rotates only its own five copies', async () => {
  const scope = 'trial-a'
  await save(scope, initial, blank())
  await expect(save(scope, initial, blank())).rejects.toThrow('分頁')
  expect(await read('trial-b')).toEqual(blank())
  let current = initial
  for (let i = 1; i <= 7; i++) {
    const next = replace(current, [{ ...trade, qty: i }])
    await save(scope, next, current, true)
    current = next
  }
  const copies = await db.copies.where('scope').equals(scope).toArray()
  expect(copies.length).toBe(5)
  expect(unpack(copies.at(-1)!.book).trades[0].qty).toBe(6)
})
const market: Market = {
  twse: '2025-01-01',
  tpex: '2025-01-01',
  quotes: {
    '0050': { code: '0050', name: '元大台灣50', exchange: '上市', price: 100, day: '2025-01-01' },
  },
}
it('imports ROC dates, quoted quantities, leading zeros and marks ambiguous items for review', () => {
  const raw =
    '日期,代號,買賣別,成交股數,單價,手續費,交易稅\r\n113/05/01,0050,買進,"1,200",167.80,0,0\r\n1130501,50,買進,1200,167.8,,\r\n2024/2/30,0050,買進,150,15,0,0\r\n2024-05-02,0050,賣出,1,180,,'
  const rows = convert(parseTable(raw), defaultFees, market, [])
  expect(rows[0].row).toMatchObject({
    code: '0050',
    qty: 1200,
    price: 167.8,
    fee: 0,
    tax: 0,
    day: '2024-05-01',
  })
  expect(rows[1].suspect).toBe(true)
  expect(rows[1].hint).toContain('零')
  expect(rows[2]).toMatchObject({ line: 4, error: '交易日期錯誤' })
  expect(rows[3].row?.fee).toBeUndefined()
})
it('rejects unsupported tickers, invalid cost and fractional shares', () => {
  const rows = convert(
    [
      ['2024年4月4日', 'junk', '買', '2', '5'],
      ['2024年4月5日', '0050', '買', '2.8', '35'],
      ['2024年4月4日', '0050', '賣', '2', '-10'],
    ],
    defaultFees,
    market,
    [],
  )
  expect(rows.every((r) => !!r.error)).toBe(true)
})
