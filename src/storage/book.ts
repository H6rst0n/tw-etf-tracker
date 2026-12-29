import {
  type Entry,
  type Book,
  type RecordVersion,
  type Fees,
  id,
  validCode,
  validDay,
  eventKey,
  blank,
  todayTW,
} from '../domain/model'
import { type Ledger } from '../domain/engine'

const validId = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9:_-]{1,150}$/.test(s)
const number = (n: unknown, lo = 0, hi = 1e13): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi
const integer = (n: unknown, lo = 0, hi = 1e10) => number(n, lo, hi) && Number.isSafeInteger(n)
const opt = (v: unknown) => v == null || number(v)
export function validFees(f: Fees) {
  return (
    !!f &&
    number(f.discount, 0, 100) &&
    [f.odd, f.minimum, f.regular].every((v) => integer(v, 0, 100000))
  )
}
export function checkEntry(e: Entry): string {
  if (!e || !validId(e.id)) return '紀錄編號錯誤'
  if (e.type === 'prefs') return validFees(e.fees) && e.id === 'preferences' ? '' : '費率設定不正確'
  if (!validCode(e.code)) return '請輸入正確的台股或新臺幣 ETF 代號'
  if (!validDay(e.day)) return '日期格式不正確'
  if (e.type === 'trade') {
    if (e.day > todayTW()) return '交易日期不可晚於今天'
    if (!['buy', 'sell'].includes(e.side)) return '買賣類別不正確'
    if (!integer(e.qty, 1, 1e9)) return '股數必須為正整數'
    if (!number(e.price, 0.000001, 1e7)) return '成交單價必須大於 0'
    if (!integer(e.order, 1, Number.MAX_SAFE_INTEGER)) return '缺少交易順序'
    if (![e.fee, e.tax].every(opt) || !validFees(e.fixed)) return '費用或費率不正確'
    if (e.memo != null && (typeof e.memo !== 'string' || e.memo.length > 120)) return '備註最多 120 字'
    if (e.regular != null && typeof e.regular !== 'boolean') return '定期定額欄位不正確'
    if (e.qty * e.price >= 1e13) return '成交金額過大'
  } else if (e.type === 'event') {
    if (
      !['cash', 'stock', 'split', 'price'].includes(e.kind) ||
      e.id !== eventKey(e.code, e.kind, e.day)
    )
      return '事件編號不正確'
    if (!number(e.rate, e.ignore ? 0 : 0.0000000001, 1e8) || !opt(e.actual) || !opt(e.oddCash))
      return '請確認每股數值與實收數字'
    if (e.denominator != null && !number(e.denominator, 1, 1e9)) return '分割前股數需大於 0'
    if (e.kind === 'stock' && e.actual != null && !integer(e.actual)) return '實收配股請填整股數'
    if (e.pay && (!validDay(e.pay) || e.pay < e.day)) return '入帳日不可早於除權息日'
    if (e.note != null && (typeof e.note !== 'string' || e.note.length > 300)) return '備註最多 300 字'
    if (e.ignore != null && typeof e.ignore !== 'boolean') return '忽略欄位不正確'
    if (e.origin !== '手動') return '只接受手動維護的事件'
  } else return '不支援的紀錄類型'
  return ''
}
export function parseBook(obj: unknown): Book {
  const input = obj as Book
  if (input?.format !== 1 || !Array.isArray(input.records) || input.records.length > 50000)
    throw Error('備份格式不符，請使用本工具匯出的 JSON 檔。')
  const ids = new Set()
  for (const r of input.records) {
    if (
      !r ||
      !validId(r.id) ||
      ids.has(r.id) ||
      !validId(r.v) ||
      !integer(r.at, 0, Number.MAX_SAFE_INTEGER) ||
      !Array.isArray(r.parents) ||
      !r.parents.every(validId) ||
      r.parents.includes(r.v)
    )
      throw Error('備份內容或版本有誤')
    ids.add(r.id)
    if (r.data !== null) {
      const issue = checkEntry(r.data)
      if (issue || r.data.id !== r.id) throw Error(issue || '備份內容與編號不符')
    }
  }
  // Whitelist keys on import. No OAuth tokens, third-party URLs, or remote prices.
  return JSON.parse(
    JSON.stringify(input, [
      'format',
      'records',
      'id',
      'v',
      'parents',
      'at',
      'data',
      'type',
      'code',
      'day',
      'side',
      'qty',
      'price',
      'order',
      'regular',
      'fee',
      'tax',
      'fixed',
      'memo',
      'kind',
      'rate',
      'denominator',
      'pay',
      'actual',
      'oddCash',
      'origin',
      'note',
      'ignore',
      'fees',
      'discount',
      'minimum',
      'odd',
    ]),
  ) as Book
}
export function replace(book: Book, updates: Entry[], removals: string[] = []): Book {
  const map = new Map(book.records.map((r) => [r.id, r]))
  const update = (key: string, v: Entry | null) => {
    const old = map.get(key)
    if (v) {
      const err = checkEntry(v)
      if (err) throw Error(err)
    }
    map.set(key, {
      id: key,
      v: id(),
      parents: old ? [...old.parents, old.v] : [],
      at: Date.now(),
      data: v,
    })
  }
  for (const key of removals) update(key, null)
  for (const row of updates) update(row.id, row)
  return { format: 1, records: [...map.values()] }
}
export const tradeProblems = (items: Ledger[]) =>
  items.flatMap((l) =>
    l.warnings
      .filter((w) => w.tradeId)
      .map((w) => ({ id: w.tradeId!, msg: l.code + ' ' + w.day + ' ' + w.msg })),
  )
export const fingerprint = (e: Entry | null) =>
  e?.type === 'trade' ? [e.code, e.day, e.side, e.qty, e.price].join('/') : ''
export const label = (d: Entry | null) =>
  !d
    ? '已刪除'
    : d.type === 'prefs'
      ? '費率折扣 ' + d.fees.discount + '%・整股低收 ' + d.fees.minimum
      : d.type === 'trade'
        ? d.day +
          ' ' +
          d.code +
          ' ' +
          (d.side === 'buy' ? '買' : '賣') +
          ' ' +
          d.qty +
          ' 股 × ' +
          d.price +
          ' 元（費 ' +
          (d.fee ?? '估') +
          '、稅 ' +
          (d.tax ?? '估') +
          '）' +
          (d.memo || '')
        : d.code +
          ' ' +
          d.day +
          ' ' +
          { cash: '配息', stock: '配股', price: '價格', split: '分割' }[d.kind] +
          ' ' +
          (d.ignore
            ? '已忽略'
            : d.rate +
              (d.denominator ? '/' + d.denominator : '') +
              ' ' +
              (d.pay ?? '') +
              (d.actual != null ? ' 實收 ' + d.actual : ''))
export type Conflict = { key: string; local: RecordVersion; remote: RecordVersion; duplicate: boolean }
export type Decision = 'local' | 'remote' | 'both'
export type Preview = {
  records: RecordVersion[]
  conflicts: Conflict[]
  add: number
  change: number
  before: number
}
// Record ancestry, not client wall clocks, determines whether an edit supersedes another.
export function compare(a: Book, b: Book, detectDuplicates = false): Preview {
  const m = new Map(a.records.map((r) => [r.id, r]))
  const incomingIds = new Set(b.records.map((r) => r.id))
  const conflicts: Conflict[] = []
  const localTrades = new Map<string, RecordVersion[]>()
  if (detectDuplicates)
    for (const v of a.records) {
      const key = fingerprint(v.data)
      if (key && !incomingIds.has(v.id)) localTrades.set(key, [...(localTrades.get(key) ?? []), v])
    }
  let add = 0,
    change = 0
  for (const remote of b.records) {
    const curr = m.get(remote.id)
    if (!curr) {
      const local = localTrades.get(fingerprint(remote.data))?.shift()
      if (local) conflicts.push({ local, remote, key: remote.id, duplicate: true })
      else if (remote.data) add++
      m.set(remote.id, remote)
    } else if (curr.v === remote.v || curr.parents.includes(remote.v)) continue
    else if (remote.parents.includes(curr.v)) {
      m.set(remote.id, remote)
      change++
    } else if (normalized(curr.data) === normalized(remote.data)) {
      const [chosen, alt] = [curr, remote].sort((a, b) => a.v.localeCompare(b.v))
      m.set(remote.id, { ...chosen, parents: [...new Set([...chosen.parents, ...alt.parents, alt.v])] })
    } else conflicts.push({ local: curr, remote, key: curr.id, duplicate: false })
  }
  return {
    records: [...m.values()],
    conflicts,
    add,
    change,
    before: a.records.filter((r) => r.data).length,
  }
}
// Restoring a backup must recover edits and deletions even when the backup is older.
export function previewBackup(current: Book, incoming: Book) {
  const p = compare(current, incoming, true)
  const byId = new Map(current.records.map((v) => [v.id, v]))
  p.conflicts = p.conflicts.filter((c) => c.duplicate)
  p.change = 0
  for (const remote of incoming.records) {
    const local = byId.get(remote.id)
    if (!local || local.v === remote.v) continue
    if (normalized(local.data) !== normalized(remote.data)) {
      p.conflicts.push({ key: local.id, local, remote, duplicate: false })
    }
  }
  return p
}
function normalized(e: Entry | null) {
  return JSON.stringify(e, (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  )
}
export function resolve(p: Preview, choices: Record<string, Decision> = {}): Book {
  const m = new Map(p.records.map((v) => [v.id, v]))
  for (const c of p.conflicts) {
    const d = choices[c.key]
    if (!['local', 'remote', 'both'].includes(d) || (!c.duplicate && d === 'both'))
      throw Error('請先核對每筆有差異的紀錄')
    if (c.duplicate) {
      if (d === 'both') continue
      const out = d === 'local' ? c.remote : c.local
      m.set(out.id, { ...out, data: null, parents: [...out.parents, out.v], v: id(), at: Date.now() })
    } else {
      const chosen = d === 'local' ? c.local : c.remote
      const parents = [...new Set([c.local.v, c.remote.v, ...c.remote.parents, ...c.local.parents])]
      m.set(chosen.id, { ...chosen, v: id(), at: Date.now(), parents })
    }
  }
  return { ...blank(), records: [...m.values()] }
}
export function signature(book: Book) {
  return book.records
    .map((r) => r.id + '=' + r.v)
    .sort()
    .join('|')
}
