import { it, expect } from 'vitest'
import { lockBackup, openBackup, isLocked } from '../src/storage/backup'
import { parseBook, replace } from '../src/storage/book'
import { defaultFees, blank } from '../src/domain/model'

it('加密備份每次獨立，原密碼能還原完整中文帳本', async () => {
  const demo = replace(blank(), [
    {
      type: 'trade',
      id: 'sample',
      day: '2025-01-02',
      code: '0050',
      price: 140,
      qty: 1000,
      side: 'buy',
      order: 1,
      memo: '僅供測試的帳本',
      fixed: defaultFees,
    },
  ])
  const phrase = crypto.randomUUID() + '示範'
  const a = await lockBackup(demo, phrase),
    b = await lockBackup(demo, phrase)
  expect(a.salt).not.toEqual(b.salt)
  expect(a.iv).not.toEqual(b.iv)
  expect(a.ciphertext).not.toEqual(b.ciphertext)
  expect(isLocked(a)).toBe(true)
  expect(isLocked(demo)).toBe(false)
  expect(JSON.stringify(a)).not.toContain('僅供測試的帳本')
  expect(JSON.stringify(a)).not.toContain(phrase)
  expect(parseBook(await openBackup(a, phrase))).toEqual(demo)
  await expect(openBackup(a, 'different password')).rejects.toThrow('未變更')
  await expect(openBackup({ ...a, ciphertext: a.ciphertext.slice(4) }, phrase)).rejects.toThrow('未變更')
  await expect(lockBackup(demo, 'short')).rejects.toThrow('12')
})
