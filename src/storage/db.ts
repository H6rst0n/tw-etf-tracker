import Dexie, { type Table } from 'dexie'
import { type Book, type History, blank, type Market } from '../domain/model'
import { signature } from './book'
type Stored = { scope: string; book: Book }
type Snapshot = { id?: number; scope: string; at: number; book: Book }
class LocalDB extends Dexie {
  books!: Table<Stored, string>
  history!: Table<History, string>
  copies!: Table<Snapshot, number>
  settings!: Table<{ key: string; value: unknown }, string>
  constructor() {
    super('tw-etf-tracker:1')
    this.version(1).stores({ books: 'scope', history: 'code', copies: '++id,scope', settings: 'key' })
  }
}
export const db = new LocalDB()
export async function read(scope: string) {
  return (await db.books.get(scope))?.book ?? blank()
}
export async function save(scope: string, book: Book, base: Book, backup = false) {
  await db.transaction('rw', db.books, db.copies, async () => {
    const current = await read(scope)
    if (signature(current) !== signature(base)) throw Error('另一個分頁已修改帳本，請重新整理後再試。')
    if (backup && current.records.length) {
      await db.copies.add({ scope, at: Date.now(), book: current })
      const stale = await db.copies.where('scope').equals(scope).reverse().offset(5).primaryKeys()
      if (stale.length) await db.copies.bulkDelete(stale)
    }
    await db.books.put({ scope, book })
  })
}
export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  return ((await db.settings.get(key))?.value as T) ?? fallback
}
export function setSetting(key: string, value: unknown) {
  return db.settings.put({ key, value })
}
export function stopHistory() {
  return db.transaction('rw', db.settings, db.history, async () => {
    await setSetting('consent', false)
    await db.history.clear()
  })
}
export function storeHistoryIfAllowed(row: History) {
  return db.transaction('rw', db.settings, db.history, async () => {
    if ((await getSetting<boolean | null>('consent', null)) !== true) return false
    await db.history.put(row)
    return true
  })
}
export const quoteCache = () => getSetting<Market | null>('quotes', null)
export async function historyFor(codes: string[]) {
  const rows = await db.history.bulkGet(codes)
  return Object.fromEntries(rows.filter((v): v is History => !!v).map((v) => [v.code, v]))
}
