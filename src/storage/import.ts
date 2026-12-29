import Papa from 'papaparse'
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'
import { type Fees, type Trade, type Market, validDay, validCode, shift, id } from '../domain/model'
import { checkEntry, fingerprint } from './book'
const headings = [
  '交易日期',
  '股票代號',
  '買賣別',
  '股數',
  '成交單價',
  '手續費',
  '交易稅',
  '定期定額',
  '備註',
  '同日順序',
]
const aliases = [
  ['交易日期', '日期', '成交日期', '年月日', '成交日', '交易日', 'date'],
  [
    '股票代號',
    '股票代碼',
    '代號',
    '商品代碼',
    '代碼',
    '證券代號',
    '證券代碼',
    '股票',
    'code',
    'symbol',
    '股票名稱',
  ],
  ['買賣別', '買賣', '類型', '交易類型', '動作', '交易別', 'side'],
  ['股數', '成交股數', '成交數量', '數量', 'qty', 'shares'],
  ['成交單價', '成交價格', '成交價', '價格', '單價', 'price'],
  ['手續費', '交易手續費', 'fee'],
  ['交易稅', '證券交易稅', '證交稅', 'tax'],
  ['定期定額', 'regular'],
  ['備註', '說明', 'memo'],
  ['同日順序', '順序', 'order'],
]
function clean(s: string) {
  return String(s ?? '')
    .trim()
    .replace(/^\uFEFF/, '')
}
const currency = (x: string) =>
  clean(x)
    .replace(/[,\s$元]/g, '')
    .replace(/^NT/i, '')
function numeric(x: string) {
  const s = currency(x)
  return /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(s) ? Number(s) : NaN
}
function getDate(x: string) {
  const raw = clean(x)
  if (/^[2-8]\d{4}(?:\.0+)?$/.test(raw)) return shift('1899-12-30', Number(raw))
  const s = raw.replace(/[年月.-]/g, '/').replace(/日$/, '')
  const m = s.match(/^(\d{2,4})\/(\d{1,2})\/(\d{1,2})$/) || s.match(/^(\d{3,4})(\d\d)(\d\d)$/)
  if (!m) return s
  return [
    Number(m[1]) + (m[1].length <= 3 ? 1911 : 0),
    m[2].padStart(2, '0'),
    m[3].padStart(2, '0'),
  ].join('-')
}
export function parseTable(text: string): string[][] {
  if (text.length > 5000000) throw Error('表格過大，請將資料分批匯入。')
  const r = Papa.parse<string[]>(text.trim(), {
    skipEmptyLines: 'greedy',
    delimitersToGuess: ['\t', ',', ';'],
  })
  if (r.errors.length) throw Error('欄位分隔或引號錯誤。請下載範本比對。')
  return r.data
}
export type Incoming = { line: number; row?: Trade; error: string; suspect: boolean; hint: string }
export function convert(table: string[][], fees: Fees, market: Market, known: Trade[]): Incoming[] {
  if (!table.length || table.length > 5001) throw Error('請每次匯入 1 至 5,000 筆。')
  const headers = table[0].map((s) => clean(s).toLowerCase().replace(/\s/g, ''))
  let cols = aliases.map((a) => headers.findIndex((h) => a.includes(h)))
  const header = cols.filter((i) => i >= 0).length >= 2
  if (header && cols.slice(0, 5).some((i) => i === -1))
    throw Error('必填欄位為交易日期、股票代號、買賣別、股數與成交單價。')
  if (!header) cols = headings.map((_, i) => i)
  const seen = new Set(known.map(fingerprint))
  const counters = new Map<string, number>()
  for (const t of known) counters.set(t.day, Math.max(counters.get(t.day) ?? 0, t.order))
  return table.slice(+header).map((r, i) => {
    const line = i + 1 + Number(header)
    const fail = (error: string): Incoming => ({ error, line, suspect: false, hint: '' })
    const [dt, raw, side, n, p, f, t, reg, memo, ord] = cols.map((j) => clean(r[j]))
    const day = getDate(dt)
    if (!validDay(day)) return fail('交易日期錯誤')
    const buy = /^(買進|買入|現買|買|現股買進|定期定額|buy|b)$/i.test(side)
    if (!buy && !/^(賣出|賣|現賣|現股賣出|sell|s)$/i.test(side)) return fail('買賣別不明')
    if (reg && !/^(是|否|0|1|Y|N|true|false)$/i.test(reg)) return fail('定期定額請填是或否')
    let code = raw.replace(/^['’]/, '').toUpperCase(),
      hint = ''
    const matches = Object.values(market.quotes).filter((q) => q.name === raw)
    if (!validCode(code) && matches.length === 1) {
      code = matches[0].code
      hint = '依名稱比對，請確認代號'
    }
    if (!validCode(code) && /^\d+$/.test(code)) {
      const found = Object.keys(market.quotes).filter(
        (k) => /^00\d+$/.test(k) && Number(k) === Number(code),
      )
      if (found.length === 1) {
        code = found[0]
        hint = '可能遺失前導零，請確認'
      }
    }
    if (!validCode(code)) return fail('無法辨認代號 ' + raw.slice(0, 14))
    if (!market.quotes[code]) hint = '查無最新行情，請核對代號'
    const order = ord ? numeric(ord) : (counters.get(day) ?? 0) + 1
    if (Number.isSafeInteger(order) && order > 0)
      counters.set(day, Math.max(counters.get(day) ?? 0, order))
    const row: Trade = {
      id: id(),
      code,
      day,
      type: 'trade',
      side: buy ? 'buy' : 'sell',
      qty: numeric(n),
      price: numeric(p),
      fee: f ? numeric(f) : undefined,
      tax: t ? numeric(t) : undefined,
      order,
      regular: side === '定期定額' || /^(是|1|Y|true)$/i.test(reg),
      fixed: { ...fees },
      memo,
    }
    const error = checkEntry(row)
    if (error) return fail(error)
    const key = fingerprint(row),
      suspect = seen.has(key)
    seen.add(key)
    return { line, row, error: '', suspect, hint }
  })
}
function xml(s: string) {
  const doc = new DOMParser().parseFromString(s, 'application/xml')
  if (doc.querySelector('parsererror') || doc.doctype) throw Error('活頁簿格式錯誤')
  return doc
}
function readWorkbook(bytes: Uint8Array): string[][] {
  let total = 0
  const files = unzipSync(bytes, {
    filter(f) {
      if (
        f.name !== 'xl/_rels/workbook.xml.rels' &&
        !/^xl\/(?:worksheets\/sheet\d+|sharedStrings|workbook)\.xml$/.test(f.name)
      )
        return false
      total += f.originalSize
      if (total > 18000000) throw Error('解壓後表格過大，請分批處理')
      return true
    },
  })
  const workbook = files['xl/workbook.xml'] ? xml(strFromU8(files['xl/workbook.xml'])) : null
  const shifted = /^(1|true)$/i.test(
    workbook?.querySelector('workbookPr')?.getAttribute('date1904') ?? '',
  )
  const link = workbook?.querySelector('sheet')?.getAttribute('r:id')
  const rels = files['xl/_rels/workbook.xml.rels']
  const target =
    link && rels
      ? [...xml(strFromU8(rels)).querySelectorAll('Relationship')]
          .find((n) => n.getAttribute('Id') === link)
          ?.getAttribute('Target')
      : null
  const sheet = target
    ? target.startsWith('/')
      ? target.slice(1)
      : 'xl/' + target
    : Object.keys(files)
        .filter((k) => k.startsWith('xl/worksheets/'))
        .sort()[0]
  if (!sheet || !files[sheet]) throw Error('找不到工作表')
  const ss = files['xl/sharedStrings.xml']
  const strings = ss
    ? Array.from(xml(strFromU8(ss)).querySelectorAll('si'), (s) => s.textContent ?? '')
    : []
  const rows: string[][] = []
  const cells = xml(strFromU8(files[sheet]))
  for (const r of cells.querySelectorAll('row')) {
    const row: string[] = []
    for (const c of r.querySelectorAll('c')) {
      const col = c.getAttribute('r')?.match(/^([A-Z]+)/)?.[1]
      const idx = col ? [...col].reduce((n, l) => 26 * n + l.charCodeAt(0) - 64, 0) - 1 : row.length
      if (idx < 0 || idx > 99) continue
      const type = c.getAttribute('t')
      const v = c.querySelector('v')?.textContent ?? ''
      if (c.querySelector('f')) throw Error('表格含公式，請先貼上為純值。')
      row[idx] =
        type === 's'
          ? (strings[Number(v)] ?? '')
          : type === 'inlineStr'
            ? (c.querySelector('is')?.textContent ?? '')
            : v
    }
    if (row.some((s) => s?.trim())) {
      if (shifted && rows.length) {
        const col = Math.max(
          0,
          rows[0].findIndex((s) => aliases[0].includes(clean(s).toLowerCase())),
        )
        if (/^\d{5}(?:\.0+)?$/.test(row[col])) row[col] = String(Number(row[col]) + 1462)
      }
      rows.push(row)
    }
  }
  return rows
}
export async function readSheet(file: File) {
  if (file.size > 6e6) throw Error('檔案超過 6 MB，請分批匯入。')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (/\.xlsx$/i.test(file.name)) return readWorkbook(bytes)
  if (!/\.(csv|tsv|txt)$/i.test(file.name)) throw Error('請選擇 .xlsx 或 .csv 格式')
  const txt = new TextDecoder().decode(bytes)
  return parseTable(txt.includes('\uFFFD') ? new TextDecoder('big5').decode(bytes) : txt)
}
export function download(name: string, raw: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([raw], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 20000)
}
export function template(excel: boolean) {
  if (!excel) {
    download('交易範本.csv', '\uFEFF' + headings.join(',') + '\r\n', 'text/csv;charset=utf-8')
    return
  }
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
    rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const links = (xs: string[][]) =>
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    xs
      .map(
        ([kind, to], i) =>
          '<Relationship Id="rId' + (i + 1) + '" Type="' + rel + '/' + kind + '" Target="' + to + '"/>',
      )
      .join('') +
    '</Relationships>'
  const files = {
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels': links([['officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml':
      '<workbook xmlns="' +
      ns +
      '" xmlns:r="' +
      rel +
      '"><sheets><sheet name="交易紀錄" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': links([
      ['worksheet', 'worksheets/sheet1.xml'],
      ['styles', 'styles.xml'],
    ]),
    'xl/styles.xml':
      '<styleSheet xmlns="' +
      ns +
      '"><fonts count="1"><font><sz val="11"/><name val="Microsoft JhengHei"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" applyNumberFormat="1" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    'xl/worksheets/sheet1.xml':
      '<worksheet xmlns="' +
      ns +
      '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="2" width="18" style="1" customWidth="1"/><col min="3" max="10" width="16" customWidth="1"/></cols><sheetData><row r="1">' +
      headings
        .map(
          (h, i) =>
            '<c r="' + String.fromCharCode(i + 65) + '1" t="inlineStr"><is><t>' + h + '</t></is></c>',
        )
        .join('') +
      '</row></sheetData></worksheet>',
  }
  const raw = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])))
  download(
    '交易範本.xlsx',
    raw.slice().buffer,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
}
