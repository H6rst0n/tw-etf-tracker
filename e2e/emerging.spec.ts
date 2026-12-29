import { test, expect } from '@playwright/test'
import { todayTW } from '../src/domain/model'

const day = todayTW()
for (const width of [320, 1280]) {
  test('興櫃日均價、入帳日、補登與重整 ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 820 })
    const errors: string[] = []
    const requests: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (r.url().startsWith('https:')) requests.push(r.url())
    })
    await page.route('**/market.json', (route) =>
      route.fulfill({
        json: {
          twse: { date: day, rows: {} },
          tpex: { date: day, rows: {} },
          esb: { date: day, rows: { '7100': ['興櫃測試公司', 31.5, day] } },
        },
      }),
    )
    await page.route('https://api.finmindtrade.com/**', async (route) => {
      const u = new URL(route.request().url())
      const dataset = u.searchParams.get('dataset')
      const data =
        dataset === 'TaiwanStockPrice'
          ? [
              {
                stock_id: '7100',
                date: '2025-01-02',
                close: 30,
                open: 29,
                min: 29,
                max: 31,
                Trading_Volume: 100,
              },
              {
                stock_id: '7100',
                date: '2025-01-03',
                close: 40,
                open: 30.25,
                min: 39,
                max: 42,
                Trading_Volume: 200,
              },
              {
                stock_id: '7100',
                date: day,
                close: 90,
                open: 40,
                min: 31,
                max: 90,
                Trading_Volume: 100,
              },
            ]
          : dataset === 'TaiwanStockDividend'
            ? [
                {
                  stock_id: '7100',
                  CashEarningsDistribution: 1,
                  CashExDividendTradingDate: '2025-12-31',
                  CashDividendPaymentDate: '2026-01-30',
                },
              ]
            : []
      await route.fulfill({
        json: { status: 200, data },
        headers: { 'Access-Control-Allow-Origin': '*' },
      })
    })
    const nav = async (i: number) => page.locator('nav button').nth(i).click()
    const btn = (name: string) => page.getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    await page.goto('/')
    await page.locator('.sampleStrip button').click()
    await expect(page.locator('.subline')).toContainText('收盤')
    await page.locator('.addBtn').click()
    await dialog.getByLabel('股票代號').fill('7100')
    await dialog.getByLabel('交易日期').fill('2025-01-02')
    await expect(dialog).toContainText('興櫃以成交日均價估值')
    await dialog.getByLabel('成交股數').fill('1000')
    await dialog.getByLabel('成交單價').fill('25')
    await dialog.locator('details.extras summary').first().click()
    await dialog.getByLabel('手續費', { exact: true }).fill('0')
    await btn('儲存交易').click()
    await expect(dialog).toHaveAccessibleName('自動查詢歷史股價與股利？')
    expect(requests).toEqual([])
    await btn('同意並自動查詢').click()
    await expect(page.locator('.balance')).toHaveText('$31,500')
    await expect(page.locator('.heroStats')).toContainText('+$7,500')
    expect(requests).toHaveLength(3)
    const holding = width < 915 ? page.locator('.stockLine') : page.locator('.holdingsTable tbody tr')
    await expect(holding).toContainText('興櫃日均價')
    await expect(holding).toBeVisible()
    if (process.env.SHOTS)
      await page.screenshot({ path: info.outputPath('emerging.png'), fullPage: true })
    await holding.click()
    await expect(dialog.locator('.metrics').filter({ hasText: '持股數' })).toContainText('興櫃日均價')
    await expect(dialog.locator('.metrics').filter({ hasText: '持股數' })).toContainText('31.5')
    await page.keyboard.press('Escape')
    await nav(3)
    await expect(page.getByText(/此區間含興櫃股票/)).toBeVisible()
    await btn('自訂').click()
    await page.getByLabel('結束日期').fill('2025-01-02')
    await page.locator('details.computation summary').click()
    await expect(page.locator('details.computation')).toContainText('興櫃日均價 30.25 元')
    await expect(page.locator('details.computation')).toContainText('$30,250')
    await expect(page.locator('body')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await nav(2)
    await btn('補登行情').click()
    await dialog.getByLabel('行情日期').fill(day)
    await dialog.getByLabel('興櫃日均價', { exact: true }).fill('32')
    await btn('儲存修正').click()
    await expect(dialog).toHaveCount(0)
    await nav(0)
    await expect(page.locator('.balance')).toHaveText('$32,000')
    await page.reload()
    await expect(page.locator('.balance')).toHaveText('$32,000')
    await expect(page.locator('.heroStats')).toContainText('+$8,000')
    expect(requests).toHaveLength(3)
    expect(errors).toEqual([])
  })
}
