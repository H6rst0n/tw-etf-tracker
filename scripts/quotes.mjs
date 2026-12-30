// Source terms and attribution in public/market.json and README.
import Papa from 'papaparse'
import { appendFile, readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
export const feeds = {
  twse: {
    url: 'https://www.twse.com.tw/exchangeReport/STOCK_DAY_ALL?response=open_data',
    id: 11549,
    name: '上市個股日成交資訊',
    close: '收盤價',
    min: 900,
  },
  tpex: {
    url: 'https://www.tpex.org.tw/web/stock/aftertrading/otc_quotes_no1430/stk_wn1430_result.php?l=zh-tw&o=data&se=EW',
    id: 11371,
    name: '上櫃股票收盤行情',
    close: '收盤',
    min: 650,
  },
  esb: {
    url: 'https://www.tpex.org.tw/web/emergingstock/lateststats/new_dl.php',
    id: 11747,
    name: '興櫃股票當日行情表',
    close: '日均價',
    min: 180,
  },
}
export function dateROC(s) {
  const digits = String(s).replace(/[/.-]/g, '')
  if (!/^\d{7,8}$/.test(digits)) throw Error('無效市場日期')
  const date =
    Number(digits.slice(0, -4)) +
    (digits.length === 7 ? 1911 : 0) +
    '-' +
    digits.slice(-4, -2) +
    '-' +
    digits.slice(-2)
  if (new Date(date).toISOString().slice(0, 10) !== date) throw Error('無效市場日期')
  return date
}
// A scheduled run can start hours late, even after midnight. Until 16:30
// in Taipei it can catch up on yesterday, without accepting any intraday rows.
export function latestFinalDay(now = new Date()) {
  const local = new Date(+now + 8 * 3600000)
  if (local.getUTCHours() * 60 + local.getUTCMinutes() < 16 * 60 + 30) {
    local.setUTCDate(local.getUTCDate() - 1)
  }
  return local.toISOString().slice(0, 10)
}
export async function downloadFeed(url, request = fetch, pause = delay) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await request(url, { signal: AbortSignal.timeout(25000) })
      if (!response.ok) {
        throw Object.assign(new Error('HTTP ' + response.status), { status: response.status })
      }
      return await response.text()
    } catch (error) {
      if (attempt || (error.status != null && error.status < 500 && error.status !== 408)) {
        throw error
      }
      await pause(2000)
    }
  }
}
export function parseFeed(source, text, prev, now = new Date()) {
  const cfg = feeds[source]
  const { data, errors } = Papa.parse(text.trim(), { skipEmptyLines: 'greedy' })
  if (errors.length) throw Error('CSV 錯誤')
  const header = data.shift() || []
  const i = header.indexOf(cfg.close)
  const idx = source === 'esb' ? 2 : 1
  const vol = header.indexOf('成交量')
  if (
    i <= idx + 1 ||
    !header[0].includes('日期') ||
    !header[idx].includes('代號') ||
    !header[idx + 1].includes('名稱') ||
    (source === 'esb' && (header[1] !== '資料時間' || vol < 0))
  )
    throw Error('市場欄位異常')
  const day = dateROC(data[0][0])
  if (day > latestFinalDay(now)) throw Error('行情尚未到盤後確認時間 ' + day)
  if (day < '2010-01-01' || (prev && day < prev.date)) throw Error('拒絕過期行情 ' + day)
  const rows = {}
  let valid = 0
  for (const row of data) {
    if (row.length !== header.length || dateROC(row[0]) !== day) throw Error('行情日期或列長不一致')
    const code = row[idx].trim(),
      name = row[idx + 1].trim()
    if (source === 'esb') {
      if (!/^[1-9]\d{3}$/.test(code)) continue
      // Intraday averages are provisional. Wait for the post-market publication.
      if (!/^\d{6}$/.test(row[1]) || row[1] < '150000') throw Error('興櫃行情尚未收市')
    }
    // TWD ordinary shares plus ETF codes, never warrants / foreign currency counters.
    if (!/^(?:[1-9]\d{3}|00\d{2,4}[ABDLRTU]?)$/.test(code)) continue
    const price = Number(row[i].replaceAll(',', ''))
    if (!name || rows[code]) throw Error('無名稱或重複代碼 ' + code)
    if (
      price > 0 &&
      Number.isFinite(price) &&
      (source !== 'esb' || Number(row[vol].replaceAll(',', '')) > 0)
    ) {
      rows[code] = [name, price, day]
      valid++
    } else {
      const old = prev?.rows[code]
      rows[code] = [name, old?.[1] ?? null, old?.[2] ?? null]
    }
  }
  if (
    valid < cfg.min ||
    valid < 0.82 * Object.keys(prev?.rows ?? {}).length ||
    valid < Object.keys(rows).length * 0.8
  )
    throw Error('有效報價異常，保留上一版')
  return { date: day, rows }
}
export function validMarket(source, market, now = new Date()) {
  try {
    const count = Object.keys(market.rows).length
    if (
      !/^\d{4}-\d\d-\d\d$/.test(market.date) ||
      dateROC(market.date) !== market.date ||
      market.date > new Date(+now + 8 * 3600000).toISOString().slice(0, 10) ||
      count < feeds[source].min ||
      count > 8000
    )
      return false
    let usable = 0
    for (const [code, v] of Object.entries(market.rows)) {
      if (
        (source === 'esb' && !/^[1-9]\d{3}$/.test(code)) ||
        !/^(?:[1-9]\d{3}|00\d{2,4}[ABDLRTU]?)$/.test(code) ||
        !Array.isArray(v) ||
        v.length !== 3 ||
        typeof v[0] !== 'string' ||
        v[0].length > 60 ||
        !v[0]
      )
        return false
      if (v[1] == null && v[2] == null) continue
      if (
        !Number.isFinite(v[1]) ||
        v[1] <= 0 ||
        v[1] > 10000000 ||
        dateROC(v[2]) !== v[2] ||
        v[2] > market.date
      )
        return false
      if (v[2] === market.date) usable++
    }
    return usable >= feeds[source].min && usable >= count * 0.8
  } catch {
    return false
  }
}
async function previouslyPublished(old) {
  const base = process.env.PUBLISHED_BASE
  if (!base) return old
  const url = new URL('market.json', base.replace(/\/?$/, '/'))
  if (url.protocol !== 'https:') throw Error('預期 HTTPS 站點')
  url.searchParams.set('rev', process.env.GITHUB_RUN_ID || '')
  const resp = await fetch(url, { signal: AbortSignal.timeout(20000), redirect: 'error' })
  if (resp.status === 404) {
    console.info('首次部署使用隨附的公開行情')
    return old
  }
  if (!resp.ok) throw Error('無法讀取前次部署，保留線上版本')
  const live = await resp.json()
  for (const source of Object.keys(feeds)) {
    // A site deployed before emerging-market support has only the two original boards.
    if (source === 'esb' && !Object.hasOwn(live, 'esb') && validMarket('esb', old.esb)) continue
    if (!validMarket(source, live[source])) throw Error('前次快照無法驗證，暫停部署')
    if (!old[source] || live[source].date >= old[source].date) old[source] = live[source]
  }
  return old
}
async function refresh() {
  const file = resolve('public/market.json')
  const old = await readFile(file, 'utf8')
    .then(JSON.parse)
    .catch((e) => {
      if (e.code === 'ENOENT') return {}
      throw e
    })
  await previouslyPublished(old)
  const scheduled = process.env.GITHUB_EVENT_NAME === 'schedule'
  const cutoff = latestFinalDay()
  const skip = async () => {
    if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, 'skip=true\n')
    console.info('行情未變，保留目前部署。')
  }
  if (scheduled && Object.keys(feeds).every((s) => old[s]?.date >= cutoff)) return skip()
  const next = {
    source:
      '金融監督管理委員會證券期貨局。臺灣證券交易所上市個股日成交資訊、證券櫃檯買賣中心上櫃股票收盤行情及興櫃股票當日行情表。上市、上櫃取收盤價，興櫃取日均價。原始版本日期見各市場 date。依政府資料開放授權條款第 1 版提供，已篩選欄位並轉換格式。',
    license: 'https://data.gov.tw/license',
    sources: Object.values(feeds).map((f) => 'https://data.gov.tw/dataset/' + f.id),
    twse: null,
    tpex: null,
    esb: null,
  }
  let warnings = 0
  await Promise.all(
    Object.keys(feeds).map(async (source) => {
      try {
        const csv = await downloadFeed(feeds[source].url)
        next[source] = parseFeed(source, csv, old[source])
        if (!validMarket(source, next[source])) throw Error('價格或資料日期不完整')
        console.log(source, next[source].date, Object.keys(next[source].rows).length)
      } catch (error) {
        console.error('::warning::' + source + ' ' + error.message)
        warnings++
        if (!validMarket(source, old[source])) throw error
        next[source] = old[source]
      }
    }),
  )
  if (
    warnings === Object.keys(feeds).length &&
    process.env.GITHUB_EVENT_NAME !== 'push' &&
    process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch'
  )
    throw Error('全部市場均無法更新，略過部署')
  if (scheduled && Object.keys(feeds).every((s) => JSON.stringify(next[s]) === JSON.stringify(old[s])))
    return skip()
  await mkdir('public', { recursive: true })
  await writeFile(file + '.tmp', JSON.stringify(next) + '\n')
  await rename(file + '.tmp', file)
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await refresh()
