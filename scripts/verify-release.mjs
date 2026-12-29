import { readFile, readdir } from 'node:fs/promises'
import { validMarket } from './quotes.mjs'
import { loadEnv } from 'vite'

const allowed =
  /^(?:(?:privacy|index)\.html|\.nojekyll|mark\.svg|example\.csv|market\.json|assets\/[A-Za-z0-9_.-]+\.(?:js|css))$/
const files = (await readdir('dist', { recursive: true, withFileTypes: true })).filter(
  (x) => !x.isDirectory(),
)
const client = loadEnv('production', process.cwd(), 'VITE_GOOGLE_CLIENT_ID').VITE_GOOGLE_CLIENT_ID
if (client && !/^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(client))
  throw Error('Invalid public web client ID')
let html = ''
for (const item of files) {
  const path = (item.parentPath + '/' + item.name).replaceAll('\\', '/')
  const relative = path.split('dist/').at(-1)
  if (!allowed.test(relative) || item.isSymbolicLink())
    throw Error('Unexpected release file: ' + relative)
  const raw = await readFile(path, 'utf8')
  if (/"protected"\s*:\s*"tw-etf-tracker\/locked-v1"/.test(raw))
    throw Error('Backup file in release: ' + relative)
  if (
    /-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:gh[pousr]_|github_pat_)[A-Za-z0-9]{18,}|GOCSPX-[A-Za-z0-9_-]{10,}|AIza[0-9A-Za-z_-]{35}|@gmail\.com|[A-Za-z]:\\+Users\\+|"(?:client_secret|refresh_token|access_token)"\s*:|"format"\s*:\s*1\s*,\s*"records"\s*:/.test(
      raw,
    )
  )
    throw Error('Sensitive configuration or a portfolio found in ' + relative)
  if (relative === 'index.html') html = raw
}
if (!html.includes('Content-Security-Policy') || !html.includes('api.finmindtrade.com/api/'))
  throw Error('Missing data access policy')
if (!client && html.includes('google.com')) throw Error('Local release must not allow Google scripts')
const market = JSON.parse(await readFile('dist/market.json', 'utf8'))
if (!['twse', 'tpex', 'esb'].every((k) => validMarket(k, market[k])))
  throw Error('Invalid exchange prices')
console.log(
  'Release checked:',
  files.length,
  'files,',
  client ? 'explicit Google integration' : 'local only',
  market.twse.date,
  market.tpex.date,
  market.esb.date,
)
