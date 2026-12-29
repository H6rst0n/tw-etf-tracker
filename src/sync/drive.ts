import { type Book, blank, id } from '../domain/model'
import { compare, parseBook, resolve, signature, type Preview, type Decision } from '../storage/book'
import { getSetting, setSetting } from '../storage/db'

export const appScope = 'https://www.googleapis.com/auth/drive.appdata'
export const configId = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim()
export const validClient = (value: string) => /^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(value)
// Production remains local-only unless the maintainer configures a web client.
// A local development preview may use a test client on loopback only.
export const localPreview = () =>
  import.meta.env.DEV && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
export const driveEnabled = () => validClient(configId) || localPreview()
type AuthResponse = { access_token: string; expires_in: number; scope: string; error?: string }
type GoogleWindow = Window & {
  google?: {
    accounts: {
      oauth2: { initTokenClient: (params: object) => { requestAccessToken: (override: object) => void } }
    }
  }
}
let loading: Promise<void> | null = null
export function loadGoogle() {
  if ((window as GoogleWindow).google?.accounts) return Promise.resolve()
  if (!loading)
    loading = new Promise<void>((ok, fail) => {
      const s = document.createElement('script')
      s.src = 'https://accounts.google.com/gsi/client'
      s.async = true
      s.referrerPolicy = 'strict-origin'
      s.onload = () => ok()
      s.onerror = () => {
        loading = null
        s.remove()
        fail(Error('Google 連線失敗，請確認網路或瀏覽器設定'))
      }
      document.head.append(s)
    })
  return loading
}
export class Expired extends Error {
  constructor() {
    super('Google 授權已到期，請重新連線。')
  }
}
export type Session = { access: string; expiry: number; uid: string }
export function authorize(client: string, uid?: string): Promise<Session> {
  return new Promise((resolve, reject) => {
    if (!validClient(client)) return reject(Error('尚未設定 Google OAuth 用戶端'))
    const lib = (window as GoogleWindow).google?.accounts.oauth2
    if (!lib) return reject(Error('Google 服務尚未載入，請稍後再試'))
    const auth = lib.initTokenClient({
      client_id: client,
      scope: 'openid ' + appScope,
      include_granted_scopes: false,
      callback: async (r: AuthResponse) => {
        try {
          if (r.error || !r.access_token || !r.scope?.split(' ').includes(appScope))
            throw Error('尚未授權 Drive 應用程式資料存取')
          const u = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
            headers: { Authorization: 'Bearer ' + r.access_token },
            signal: AbortSignal.timeout(15000),
          })
          if (!u.ok) throw Error('無法確認 Google 帳號')
          const { sub } = await u.json()
          if (!sub || typeof sub !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(sub))
            throw Error('無法辨識帳號')
          if (uid && sub !== uid)
            throw Error('選擇的帳號與原帳本不同。請先切回本機模式，再連結其他帳號。')
          resolve({
            access: r.access_token,
            expiry: Date.now() + Number(r.expires_in) * 1000 - 30000,
            uid: sub,
          })
        } catch (e) {
          reject(e)
        }
      },
      error_callback: (e: { type: string }) =>
        reject(
          Error(
            e.type === 'popup_failed_to_open'
              ? '瀏覽器封鎖了授權視窗，請允許彈出式視窗。'
              : '已取消連線，帳本仍保存在本機。',
          ),
        ),
    })
    auth.requestAccessToken(uid ? { login_hint: uid, prompt: '' } : { prompt: 'select_account' })
  })
}
const root = 'https://www.googleapis.com/drive/v3/files'
export type DriveFile = { id: string; name: string; version: string; size?: string }
export class Drive {
  session: Session
  ctrl = new AbortController()
  cache = new Map<string, { version: string; book: Book }>()
  constructor(s: Session) {
    this.session = s
  }
  get scope() {
    return 'google-' + this.session.uid
  }
  close() {
    this.ctrl.abort()
    this.cache.clear()
    this.session.access = ''
  }
  async call(url: string, opts: RequestInit = {}) {
    if (Date.now() >= this.session.expiry) throw new Expired()
    const r = await fetch(url, {
      ...opts,
      headers: { ...opts.headers, Authorization: 'Bearer ' + this.session.access },
      credentials: 'omit',
      signal: AbortSignal.any([this.ctrl.signal, AbortSignal.timeout(25000)]),
    })
    if (r.status === 401) throw new Expired()
    if (!r.ok) throw Error('Drive 暫時無法同步（' + r.status + '），資料仍在本機。')
    return r.json()
  }
  async list() {
    let page = '',
      all: DriveFile[] = []
    do {
      const p = new URLSearchParams({
        spaces: 'appDataFolder',
        q: "trashed = false and name contains 'twetf.v1.'",
        fields: 'nextPageToken,files(id,name,version,size)',
        pageSize: '100',
      })
      if (page) p.set('pageToken', page)
      const result = await this.call(root + '?' + p)
      all = all.concat(result.files ?? [])
      page = result.nextPageToken
    } while (page)
    return all.filter((f) => /^twetf\.v1\.[a-f0-9-]+\.json$/.test(f.name))
  }
  async fetchFile(f: DriveFile) {
    if (Number(f.size) > 20 * 1024 * 1024) throw Error('雲端資料超過 20 MB，請先備份帳本。')
    const cached = this.cache.get(f.id)
    if (cached?.version === f.version) return cached.book
    const book = parseBook(await this.call(root + '/' + encodeURIComponent(f.id) + '?alt=media'))
    this.cache.set(f.id, { version: f.version, book })
    return book
  }
  async write(book: Book, filename: string, file?: DriveFile) {
    const data = JSON.stringify(book)
    if (new Blob([data]).size > 5_000_000) throw Error('帳本超過 5 MB 同步上限，請先下載備份。')
    const url = 'https://www.googleapis.com/upload/drive/v3/files'
    if (file) {
      const meta = await this.call(root + '/' + encodeURIComponent(file.id) + '?fields=version')
      if (meta.version !== file.version) throw Error('雲端版本剛更新，請再次比對。')
      await this.call(url + '/' + encodeURIComponent(file.id) + '?uploadType=media', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: data,
      })
    } else {
      const sep = 'twetf_' + id()
      const meta = { name: filename, mimeType: 'application/json', parents: ['appDataFolder'] }
      const part = '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'
      const body =
        '--' +
        sep +
        part +
        JSON.stringify(meta) +
        '\r\n--' +
        sep +
        part +
        data +
        '\r\n--' +
        sep +
        '--\r\n'
      await this.call(url + '?uploadType=multipart', {
        method: 'POST',
        headers: { 'Content-Type': 'multipart/related; boundary=' + sep },
        body,
      })
    }
  }
}
export type AskReview = (
  preview: Preview,
  localLabel: string,
  incomingLabel: string,
) => Promise<Record<string, Decision>>
// One snapshot per installation prevents an offline device overwriting another device's changes.
export async function syncDrive(
  d: Drive,
  book: Book,
  ask: AskReview,
  first: boolean,
  check: () => Promise<void>,
  local?: Book,
  withLocal?: (cloud: Book, local: Book) => Promise<Book>,
  validate?: (merged: Book) => void,
) {
  let device = await getSetting('deviceId', '')
  if (!device) {
    device = id()
    await setSetting('deviceId', device)
  }
  const own = 'twetf.v1.' + device + '.json'
  const files = (await d.list()).sort((a, b) => a.name.localeCompare(b.name))
  let merged = book,
    previous = blank(),
    reviewed = false
  for (const f of files) {
    const other = await d.fetchFile(f)
    if (f.name === own) previous = other
    const p = compare(merged, other, true)
    const hasChanges = signature(merged) !== signature(other)
    const choices =
      p.conflicts.length ||
      (first && hasChanges && p.before > 0 && other.records.some((r) => r.data) && !reviewed)
        ? await ask(p, '目前帳本', 'Google Drive')
        : {}
    merged = resolve(p, choices)
    reviewed = reviewed || hasChanges
  }
  if (local && withLocal) merged = await withLocal(merged, local)
  await check()
  if (validate) validate(merged)
  if (signature(merged) !== signature(previous))
    await d.write(
      merged,
      own,
      files.find((f) => f.name === own),
    )
  return merged
}
