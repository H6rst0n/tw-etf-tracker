import { test, expect, type Page, type Browser } from '@playwright/test'
import type { Book } from '../src/domain/model'
import { todayTW } from '../src/domain/model'

// The isolated Vite dev server exposes a loopback-only test client setting.
test.use({ baseURL: 'http://127.0.0.1:4409' })
type Entry = { name: string; v: number; book: Book }
class Cloud {
  files = new Map<string, Entry[]>()
  writes = 0
  async device(browser: Browser, baseURL: string) {
    const page = await browser.newPage({
      baseURL,
      viewport: { width: 1100, height: 830 },
      locale: 'zh-TW',
    })
    const control = { user: 'alpha', expired: false, blocked: false, calls: 0 }
    await page.route('**/market.json', (r) =>
      r.fulfill({
        json: {
          twse: { date: todayTW(), rows: { '00878': ['國泰永續高股息', 31, todayTW()] } },
          tpex: { date: todayTW(), rows: {} },
        },
      }),
    )
    await page.route('https://accounts.google.com/gsi/client', async (r) => {
      control.calls++
      await r.fulfill({
        contentType: 'application/javascript',
        body: "window.google={accounts:{oauth2:{initTokenClient: c=>({requestAccessToken:()=>{if(window.testBlock)c.error_callback({type:'popup_failed_to_open'});else c.callback({scope:c.scope,access_token:'synthetic-grant',expires_in:3600})}})}}}",
      })
    })
    await page.route('https://openidconnect.googleapis.com/**', (r) =>
      r.fulfill({ json: { sub: control.user } }),
    )
    await page.route('https://www.googleapis.com/**', async (r) => {
      control.calls++
      const req = r.request(),
        url = new URL(req.url())
      if (req.headers()['authorization'] !== 'Bearer synthetic-grant' || control.expired)
        return r.fulfill({ status: 401, json: {} })
      const user = control.user
      if (!this.files.has(user)) this.files.set(user, [])
      const files = this.files.get(user)!
      const type = url.searchParams.get('uploadType')
      const i = Number(url.pathname.split('/').at(-1))
      if (type === 'multipart') {
        const parts = req
          .postData()!
          .split(/\r\n/)
          .filter((s) => s.startsWith('{'))
          .map((s) => JSON.parse(s))
        expect(parts[0].parents).toEqual(['appDataFolder'])
        expect(req.postData()).not.toMatch(/synthetic-grant|FinMind|id_token/)
        files.push({ name: parts[0].name, v: 1, book: parts[1] })
        this.writes++
        return r.fulfill({ json: { id: String(files.length - 1) } })
      }
      if (type === 'media') {
        expect(req.method()).toEqual('PATCH')
        files[i].book = JSON.parse(req.postData()!)
        files[i].v++
        this.writes++
        return r.fulfill({ json: { id: String(i) } })
      }
      if (url.searchParams.has('spaces')) {
        expect(url.searchParams.get('spaces')).toBe('appDataFolder')
        return r.fulfill({
          json: { files: files.map((f, i) => ({ id: String(i), name: f.name, version: String(f.v) })) },
        })
      }
      if (url.searchParams.get('alt') === 'media') return r.fulfill({ json: files[i].book })
      return r.fulfill({ json: { version: String(files[i].v) } })
    })
    await page.goto('/')
    await page.locator('.sampleStrip button').click()
    return { page, control }
  }
}
const nav = (p: Page, i: number) => p.locator('nav button').nth(i).click()
const dialog = (p: Page) => p.getByRole('dialog')
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const synced = (p: Page) => expect(p.locator('.subline')).toContainText('已同步')
async function connect(p: Page) {
  await nav(p, 4)
  await button(p, '連結 Google Drive').click()
  if (await p.getByText('自架網站的用戶端設定').count()) {
    await p.getByText('自架網站的用戶端設定').click()
    await p.getByLabel('Google 用戶端 ID').fill('123-local-test.apps.googleusercontent.com')
    await button(p, '套用設定').click()
  }
  await button(p, '使用 Google 連線').click()
}
async function add(p: Page, quantity: string) {
  await p.locator('.addBtn').click()
  await dialog(p).getByLabel('股票代號').fill('00878')
  await dialog(p).getByLabel('交易日期').fill('2025-01-02')
  await dialog(p).getByLabel('成交股數').fill(quantity)
  await dialog(p).getByLabel('成交單價').fill('30')
  await button(p, '儲存交易').click()
}
async function sync(p: Page) {
  await nav(p, 4)
  await button(p, '立即同步').click()
  await synced(p)
}
async function has(p: Page, q: string) {
  await nav(p, 0)
  await expect(p.locator('.holdingsTable tbody td').nth(1)).toHaveText(q)
}
async function edit(p: Page, q: string) {
  await nav(p, 1)
  await p.locator('.record.trade').last().click()
  await dialog(p).getByLabel('成交股數').fill(q)
  await button(p, '儲存交易').click()
  await expect(dialog(p)).toHaveCount(0)
}
test('two synthetic browsers, consent, conflicts, offline queue and account separation', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(80000)
  const cloud = new Cloud()
  const { page: a, control: ca } = await cloud.device(browser, baseURL!)
  const { page: b, control: cb } = await cloud.device(browser, baseURL!)
  await add(a, '100')
  await button(a, '先不用').click()
  expect(ca.calls).toBe(0)
  await connect(a)
  await expect(dialog(a)).toContainText('新增 1 筆')
  await button(a, '確認合併').click()
  await synced(a)
  expect(cloud.writes).toBe(1)
  await connect(b)
  await button(b, '先不用').click()
  await synced(b)
  await has(b, '100')
  expect(cb.calls).toBeGreaterThan(1)
  const beforeAddition = cloud.writes
  await add(b, '20')
  // A click can return before the IndexedDB commit clears the previous "synced" state.
  await has(b, '120')
  await expect.poll(() => cloud.writes, { timeout: 10000 }).toBe(beforeAddition + 1)
  await synced(b)
  await sync(a)
  await has(a, '120')
  const written = cloud.writes
  await sync(a)
  expect(cloud.writes).toBe(written)
  await a.context().setOffline(true)
  await edit(a, '110')
  await expect(a.locator('.subline')).toContainText('1 筆')
  const beforeEdit = cloud.writes
  await edit(b, '135')
  await expect.poll(() => cloud.writes, { timeout: 10000 }).toBe(beforeEdit + 1)
  await synced(b)
  await a.context().setOffline(false)
  await expect(dialog(a)).toContainText('同一紀錄的內容不同')
  await dialog(a).getByRole('radio').last().check()
  await button(a, '確認合併').click()
  await synced(a)
  await has(a, '155')
  await sync(b)
  await has(b, '155')
  ca.expired = true
  await add(a, '5')
  await expect(dialog(a)).toHaveAccessibleName('Google Drive 同步暫停')
  await expect(dialog(a)).toContainText('1 筆待同步')
  await button(a, '稍後').click()
  await has(a, '160')
  const before = cloud.writes
  await a.reload()
  await expect(dialog(a)).toContainText('1 筆待同步')
  ca.expired = false
  ca.user = 'beta'
  await dialog(a).getByRole('button', { name: '重新連線' }).click()
  await expect(a.getByRole('status')).toContainText('選擇的帳號與原帳本不同')
  expect(cloud.writes).toEqual(before)
  expect(cloud.files.has('beta')).toBe(false)
  ca.user = 'alpha'
  await a.locator('.notice').getByText('重新連線').click()
  await dialog(a).getByRole('button', { name: '重新連線' }).click()
  await synced(a)
  expect(cloud.writes).toEqual(before + 1)
  await sync(b)
  await has(b, '160')
  await nav(a, 4)
  await button(a, '停止同步並切回本機帳本').click()
  await button(a, '確定切回本機').click()
  await has(a, '100')
  ca.user = 'beta'
  await connect(a)
  await button(a, '只開啟雲端帳本').click()
  await synced(a)
  await nav(a, 0)
  await expect(a.getByText('從第一筆買進開始')).toBeVisible()
  expect(cloud.files.get('beta')).toHaveLength(0)
  await a.close()
  await b.close()
})
test('blocked OAuth popup does not upload or lose local trades', async ({ browser, baseURL }) => {
  const cloud = new Cloud()
  const { page } = await cloud.device(browser, baseURL!)
  await add(page, '70')
  await button(page, '先不用').click()
  await page.evaluate(() => {
    Object.assign(window, { testBlock: true })
  })
  await connect(page)
  await expect(page.getByRole('status')).toContainText('瀏覽器封鎖')
  await has(page, '70')
  expect(cloud.writes).toBe(0)
  await page.close()
})
