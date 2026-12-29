import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { strFromU8, strToU8, zipSync, unzipSync } from 'fflate'
import { todayTW } from '../src/domain/model'

const day = todayTW()
const table =
  '交易日期\t股票代號\t買賣別\t股數\t成交單價\t手續費\t交易稅\n2025/01/02\t00878\t買進\t1000\t30\t30\t0\n2025/02/05\t00878\t賣出\t400\t32\t8\t12'
const button = (p: Page, s: string) => p.getByRole('button', { name: s, exact: true })
const dialog = (p: Page) => p.getByRole('dialog')
const label = (p: Page, s: string) => dialog(p).getByLabel(s, { exact: true })
const activePrice = 31
async function prepare(page: Page) {
  const outbound: string[] = []
  page.on('request', (r) => {
    if (r.url().startsWith('https:')) outbound.push(r.url())
  })
  await page.route('**/market.json', async (r) =>
    r.fulfill({
      json: {
        twse: {
          date: day,
          rows: { '00878': ['國泰永續高股息', activePrice, day], '0050': ['元大台灣50', 50, day] },
        },
        tpex: { date: day, rows: {} },
      },
    }),
  )
  await page.route('https://api.finmindtrade.com/**', async (r) => {
    const url = new URL(r.request().url())
    const data =
      url.searchParams.get('dataset') === 'TaiwanStockDividend'
        ? [
            {
              stock_id: '00878',
              CashEarningsDistribution: 1,
              CashExDividendTradingDate: '2025-02-05',
              CashDividendPaymentDate: '2025-03-10',
            },
          ]
        : url.searchParams.get('dataset') === 'TaiwanStockPrice'
          ? [
              { stock_id: '00878', date: '2025-12-31', close: 30 },
              { stock_id: '00878', date: '2025-02-05', close: 32 },
              { stock_id: '00878', date: '2025-01-02', close: 30 },
            ]
          : []
    await r.fulfill({ json: { status: 200, data }, headers: { 'Access-Control-Allow-Origin': '*' } })
  })
  await page.goto('/')
  await expect(page.locator('.sampleStrip')).toBeVisible()
  return outbound
}
async function fillTrade(p: Page, sell = false) {
  await p.locator('.addBtn').click()
  if (sell) await dialog(p).getByRole('button', { name: '賣出' }).click()
  await label(p, '股票代號').fill('00878')
  await label(p, '交易日期').fill(sell ? '2025-02-05' : '2025-01-02')
  await label(p, '成交股數').fill(sell ? '400' : '1000')
  await label(p, '成交單價').fill(sell ? '32' : '30')
  await dialog(p).locator('details.extras').first().locator('summary').click()
  await label(p, '手續費').fill(sell ? '8' : '30')
  if (sell) await label(p, '證券交易稅').fill('12')
  await button(p, '儲存交易').click()
}
async function paste(p: Page, raw = table) {
  await p.locator('.importBtn').click()
  await dialog(p).locator('textarea').fill(raw)
  await button(p, '預覽貼上資料').click()
}
async function downloadTemplate(p: Page, kind: string) {
  const result = p.waitForEvent('download')
  await button(p, kind).click()
  const f = await result
  return readFileSync(await f.path())
}
async function templateUpload(p: Page, kind: string) {
  await p.locator('.importBtn').click()
  const original = await downloadTemplate(p, kind)
  let buffer: Buffer
  if (kind === 'Excel') {
    const fs = unzipSync(original)
    const filename = 'xl/worksheets/sheet1.xml'
    const sheet = strFromU8(fs[filename])
    expect(sheet).toContain('股票代號')
    const xs = table
      .split('\n')
      .slice(1)
      .map(
        (row, i) =>
          '<row r="' +
          (i + 2) +
          '">' +
          row
            .split('\t')
            .map(
              (v, j) =>
                '<c r="' +
                String.fromCharCode(65 + j) +
                (i + 2) +
                '" t="inlineStr"><is><t>' +
                v +
                '</t></is></c>',
            )
            .join('') +
          '</row>',
      )
      .join('')
    fs[filename] = strToU8(sheet.replace('</sheetData>', xs + '</sheetData>'))
    buffer = Buffer.from(zipSync(fs))
  } else {
    expect(original.toString('utf8')).toContain('成交單價')
    buffer = Buffer.concat([
      original,
      Buffer.from(
        table
          .split('\n')
          .slice(1)
          .map((row) => row.replaceAll('\t', ',') + ',,,')
          .join('\r\n'),
      ),
    ])
  }
  await dialog(p)
    .locator('input[type=file]')
    .setInputFiles({
      name: 'trial.' + (kind === 'Excel' ? 'xlsx' : 'csv'),
      mimeType: 'application/octet-stream',
      buffer,
    })
}
async function checkResult(p: Page, profit = '2,350') {
  await expect(p.locator('.balance')).toHaveText('$18,600')
  await expect(p.locator('.heroStats')).toContainText('+$' + profit)
  const tr = p.locator('.holdingsTable tbody tr')
  await expect(tr).toHaveCount(1)
  await expect(tr.locator('td').nth(1)).toHaveText('600')
  await expect(tr.locator('td').nth(2)).toHaveText('30.03')
  await expect(tr.locator('td').nth(5)).toHaveText('+768')
  await expect(tr.locator('td').nth(6)).toHaveText('+582')
}
for (const method of ['手動', '貼上', 'Excel', 'CSV']) {
  test(method + ' 交易輸入一致、首次同意前不對外查詢', async ({ page }) => {
    const calls = await prepare(page)
    if (method === '手動') await fillTrade(page)
    else {
      if (method === '貼上') await paste(page)
      else await templateUpload(page, method)
      await button(page, '匯入 2 筆').click()
    }
    await expect(dialog(page)).toHaveAccessibleName('自動查詢歷史股價與股利？')
    expect(calls).toEqual([])
    await button(page, '同意並自動查詢').click()
    if (method === '手動') await fillTrade(page, true)
    await checkResult(page)
    expect(calls).toHaveLength(3)
    for (const s of calls) {
      expect(s).toMatch(
        /^https:\/\/api\.finmindtrade\.com\/api\/v4\/data\?dataset=TaiwanStock\w+&data_id=00878&start_date=(2005-05-01|2024-01-01)$/,
      )
    }
    await page.reload()
    await checkResult(page)
    expect(calls).toHaveLength(3)
  })
}
test('同一瀏覽器撤回行情查詢同意，同時停用另一分頁並保留帳本', async ({ page, context }) => {
  const first = await prepare(page)
  await paste(page)
  await button(page, '匯入 2 筆').click()
  await button(page, '同意並自動查詢').click()
  await checkResult(page)
  const other = await context.newPage()
  const queries: string[] = []
  await other.route('https://api.finmindtrade.com/**', async (route) => {
    queries.push(route.request().url())
    await route.abort()
  })
  await other.route('**/market.json', (r) =>
    r.fulfill({
      json: {
        twse: { date: day, rows: { '00878': ['國泰永續高股息', 31, day] } },
        tpex: { date: day, rows: {} },
      },
    }),
  )
  await other.goto('/')
  await checkResult(other)
  await page.locator('nav button').nth(4).click()
  await page.locator('.settingRow').filter({ hasText: '歷史股價與股利' }).click()
  await button(page, '停用並清除快取').click()
  await checkResult(other, '1,350')
  await other.getByRole('button', { name: '更新行情' }).click()
  await other.reload()
  await checkResult(other, '1,350')
  expect(first).toHaveLength(3)
  expect(queries).toEqual([])
  await other.close()
})
test('修改實收、還原來源、手機切換、績效和匯出', async ({ page }) => {
  await prepare(page)
  await paste(page)
  await button(page, '匯入 2 筆').click()
  await button(page, '同意並自動查詢').click()
  await checkResult(page)
  await page.locator('nav button').nth(2).click()
  await page.locator('.income').first().click()
  await label(page, '實收總金額').fill('990')
  await button(page, '儲存修正').click()
  await page.locator('nav button').nth(0).click()
  await checkResult(page, '2,340')
  await page.setViewportSize({ width: 320, height: 730 })
  await button(page, '查看價差損益明細').click()
  for (const amount of ['+$768', '+$582', '$18,018', '+$1,350', '$990', '+$2,340']) {
    await expect(dialog(page)).toContainText(amount)
  }
  await page.keyboard.press('Escape')
  const row = page.locator('.stockLine')
  for (const [k, v] of [
    ['總損益', '+$2,340'],
    ['持股市值', '$18,600'],
    ['累積股息', '$990'],
  ]) {
    await page.locator('.metricTabs').getByText(k).click()
    await expect(row).toContainText(v)
  }
  await row.click()
  await expect(dialog(page)).toContainText('+$2,340')
  await page.keyboard.press('Escape')
  await page.locator('nav button').nth(3).click()
  await button(page, '自訂').click()
  await page.getByLabel('開始日期').fill('2025-02-05')
  await page.getByLabel('結束日期').fill('2025-03-10')
  await expect(page.locator('.metric').first()).toContainText('+$2,970')
  await expect(page.locator('.metrics')).not.toContainText('年化報酬率')
  await page.locator('nav button').nth(4).click()
  if (!process.env.VITE_GOOGLE_CLIENT_ID)
    await expect(page.getByRole('button', { name: '連結 Google Drive' })).toHaveCount(0)
  await page.getByText('備份與還原').click()
  const pending = page.waitForEvent('download')
  await button(page, '下載帳本備份').click()
  const result = await pending
  const raw = readFileSync(await result.path(), 'utf8')
  expect(raw).not.toMatch(/token|FinMind|google-|prices|history/i)
  expect(JSON.parse(raw).records).toHaveLength(3)
  const device = await page
    .context()
    .browser()!
    .newPage({ baseURL: new URL(page.url()).origin, viewport: { width: 390, height: 780 } })
  try {
    await prepare(device)
    await device.locator('nav button').nth(4).click()
    await button(device, '還原自己的帳本').click()
    await dialog(device)
      .locator('input[type=file]')
      .setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(raw) })
    await expect(device.getByRole('dialog', { name: '還原預覽' })).toContainText('原有 0 筆，新增 3 筆')
    await button(device, '確認合併').click()
    await button(device, '同意並自動查詢').click()
    await expect(device.locator('.heroStats')).toContainText('+$2,340')
    await expect(device.locator('.stockLine')).toHaveCount(1)
  } finally {
    await device.close()
  }
  await page.keyboard.press('Escape')
  await page.locator('nav button').nth(2).click()
  await page.locator('.income').first().click()
  await button(page, '還原來源').click()
  await button(page, '確認移除').click()
  await expect(page.locator('.income')).toContainText('$1,000')
  await page.locator('nav button').nth(4).click()
  await page.getByText('備份與還原').click()
  await dialog(page)
    .locator('input[type=file]')
    .setInputFiles({ name: 'trial.json', mimeType: 'application/json', buffer: Buffer.from(raw) })
  const review = page.getByRole('dialog', { name: '還原預覽' })
  await expect(review).toContainText('需核對 1 筆')
  await review.getByRole('radio').last().check()
  await review.getByRole('button', { name: '確認合併' }).click()
  await expect(dialog(page)).toHaveCount(0)
  await page.locator('nav button').nth(0).click()
  await expect(page.locator('.heroStats')).toContainText('+$2,340')
})
test('帳本可選加密，另一個瀏覽器以密碼開啟後才預覽，不需連線查詢', async ({
  page,
  browser,
  baseURL,
}) => {
  const calls = await prepare(page)
  await paste(page)
  await button(page, '匯入 2 筆').click()
  await button(page, '先不用').click()
  await checkResult(page, '1,350')
  await page.locator('nav button').nth(4).click()
  await button(page, '備份帳本').click()
  await button(page, '下載加密備份').click()
  const pw = crypto.randomUUID()
  await label(page, '備份密碼').fill(pw)
  await label(page, '再輸入一次').fill('different')
  await button(page, '建立加密備份').click()
  await expect(dialog(page)).toContainText('兩次輸入的備份密碼不同')
  await label(page, '再輸入一次').fill(pw)
  const encrypted = await downloadTemplate(page, '建立加密備份')
  const raw = JSON.parse(encrypted.toString())
  expect(raw.protected).toBe('tw-etf-tracker/locked-v1')
  expect(raw.records).toBeUndefined()
  expect(calls).toEqual([])
  const mobile = await browser.newPage({ baseURL, viewport: { width: 320, height: 740 } })
  try {
    const outbound = await prepare(mobile)
    await mobile.locator('nav button').nth(4).click()
    await button(mobile, '還原自己的帳本').click()
    await dialog(mobile)
      .locator('input[type=file]')
      .setInputFiles({ name: 'transfer.json', mimeType: 'application/json', buffer: encrypted })
    await label(mobile, '備份密碼').fill('unrelated-test-password')
    await button(mobile, '解密並預覽').click()
    await expect(dialog(mobile)).toContainText('未變更目前帳本')
    await label(mobile, '備份密碼').fill(pw)
    await button(mobile, '解密並預覽').click()
    await expect(mobile.getByRole('dialog', { name: '還原預覽' })).toContainText('原有 0 筆，新增 2 筆')
    await button(mobile, '確認合併').click()
    await button(mobile, '先不用').click()
    await expect(mobile.locator('.heroStats')).toContainText('+$1,350')
    await expect(mobile.locator('.balance')).toContainText('$18,600')
    expect(outbound).toEqual([])
  } finally {
    await mobile.close()
  }
})
test('拒絕自動查詢、重複列、錯誤與超賣保護', async ({ page }) => {
  const calls = await prepare(page)
  await paste(page, table + '\n' + table.split('\n')[1] + '\n2025/02/30\t0050\t買進\t10\t20\t0\t0')
  await expect(dialog(page)).toContainText('疑似重複 1 筆，錯誤 1 筆')
  await button(page, '匯入 2 筆').click()
  await button(page, '先不用').click()
  await expect(page.locator('.heroStats')).toContainText('+$1,350')
  await page.locator('nav button').nth(1).click()
  await page.locator('.record.trade').last().click()
  await expect(dialog(page)).toContainText('儲存後將重算 1 筆')
  await button(page, '刪除交易').click()
  await button(page, '確認移除').click()
  await expect(dialog(page)).toContainText('超過持股')
  await page.reload()
  await expect(page.locator('.heroStats')).toContainText('+$1,350')
  expect(calls).toHaveLength(0)
})
