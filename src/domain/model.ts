export type Code = string
export type Day = string // yyyy-mm-dd, Asia/Taipei
export type Fees = { discount: number; minimum: number; odd: number; regular: number }
export const defaultFees: Fees = { discount: 100, minimum: 20, odd: 1, regular: 1 }
export type Trade = {
  type: 'trade'
  id: string
  code: Code
  day: Day
  side: 'buy' | 'sell'
  qty: number
  price: number
  order: number
  regular?: boolean
  fee?: number
  tax?: number
  fixed: Fees
  memo?: string
}
export type Kind = 'cash' | 'stock' | 'split' | 'price'
export type Action = {
  type: 'event'
  kind: Kind
  id: string
  code: Code
  day: Day
  // cash per share, shares per share, split new/old, or close
  rate: number
  denominator?: number
  pay?: Day
  actual?: number
  oddCash?: number
  origin?: '已核對公告' | 'FinMind' | '手動' | '示範'
  note?: string
  ignore?: boolean
  source?: string
  check?: string
}
export type Entry = Trade | Action | { type: 'prefs'; id: 'preferences'; fees: Fees }
export type RecordVersion = { id: string; v: string; parents: string[]; at: number; data: Entry | null }
export type Book = { format: 1; records: RecordVersion[] }
export type Quote = {
  code: string
  name: string
  price: number | null
  day: Day | null
  exchange: '上市' | '上櫃' | '興櫃'
}
export type Market = { quotes: Record<string, Quote>; twse: Day; tpex: Day; esb?: Day }
export type History = {
  code: string
  at: number
  actions: Action[]
  prices: Record<Day, number>
  errors: string[]
  start: Day
  emergingThrough?: Day
  missingAverages?: Day[]
  priceVersion?: number
}
export type Context = {
  market: Market
  history: Record<string, History>
  today: Day
  demo?: boolean
  consent: boolean
}
export const EMPTY_MARKET: Market = { quotes: {}, twse: '', tpex: '' }
export const blank = (): Book => ({ format: 1, records: [] })
export const id = () => crypto.randomUUID()
export const dayMS = 86400000
export const days = (a: Day, b: Day) => Math.round((Date.parse(b) - Date.parse(a)) / dayMS)
export const shift = (s: Day, n: number) => new Date(+new Date(s) + n * dayMS).toISOString().slice(0, 10)
export const todayTW = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
export function validDay(s: unknown): s is Day {
  return (
    typeof s === 'string' &&
    /^(19|20)\d\d-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    shift(s, 0) === s
  )
}
export function yearAfter(s: Day) {
  const y = +s.slice(0, 4) + 1
  const tryDay = y + s.slice(4)
  return validDay(tryDay) ? tryDay : y + '-02-28'
}
export const validCode = (s: unknown): s is string =>
  typeof s === 'string' && /^(?:[1-9]\d{3}|00\d{2,4}[ABDLRTU]?)$/.test(s)
export const isEtf = (s: string) => s.startsWith('00')
export function isEmerging(ctx: Context, code: Code, date: Day = ctx.today) {
  return (
    ctx.market.quotes[code]?.exchange === '興櫃' || date <= (ctx.history[code]?.emergingThrough || '')
  )
}
export function priceLabel(ctx: Context, code: Code, date?: Day) {
  return isEmerging(ctx, code, date) ? '興櫃日均價' : '收盤價'
}
export const eventKey = (c: Code, k: Kind, d: Day) => [c, k, d].join(':')
export const sortTrades = (a: Trade, b: Trade) =>
  a.day.localeCompare(b.day) || a.order - b.order || a.id.localeCompare(b.id)
export const kindLabels: Record<Kind, string> = {
  cash: '現金配息',
  stock: '股票股利',
  split: '分割／反分割',
  price: '收盤價',
}
export function unpack(book: Book) {
  const trades: Trade[] = [],
    actions: Action[] = []
  let fees = defaultFees
  for (const r of book.records) {
    const e = r.data
    if (e?.type === 'trade') trades.push(e)
    if (e?.type === 'event') actions.push(e)
    if (e?.type === 'prefs') fees = e.fees
  }
  const codes = [...new Set(trades.map((t) => t.code))].sort()
  return { trades: trades.sort(sortTrades), actions, fees, codes }
}
export function amount(n: number | undefined | null, digits = 0, signed = false) {
  if (n == null || !Number.isFinite(n)) return '—'
  return (signed && n > 0 ? '+' : '') + n.toLocaleString('zh-TW', { maximumFractionDigits: digits })
}
export const dollars = (n: number | null | undefined) =>
  n == null ? '—' : (n < 0 ? '−' : '') + '$' + amount(Math.abs(n))
export const percent = (x: number | null) =>
  x == null || !Number.isFinite(x)
    ? '—'
    : (x > 0 ? '+' : '') +
      (x * 100).toLocaleString('zh-TW', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
      '%'
export const tone = (x: number | null | undefined) => (x == null || x === 0 ? '' : x > 0 ? 'up' : 'down')
