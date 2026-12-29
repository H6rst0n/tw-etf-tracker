import { test, expect, type Page } from '@playwright/test'
async function fits(page: Page) {
  const diag = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
    bad: [
      ...document.querySelectorAll(
        'button,th,td,dialog,h1,h2,label,header,.metric,.recMain,.yieldRow,section.hero,.balance,.record,.recValue,.stockLine,.switch',
      ),
    ]
      .filter((n) => n.clientWidth && n.scrollWidth - n.clientWidth > 3)
      .map((n) => [n.tagName, n.className, n.textContent?.slice(0, 60), n.scrollWidth, n.clientWidth]),
  }))
  expect(diag.content).toBeLessThanOrEqual(diag.width)
  expect(diag.bad).toEqual([])
}
for (const width of [320, 390, 768, 1280]) {
  test('responsive home and dialogs ' + width, async ({ page }, info) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.setViewportSize({ width, height: width === 320 ? 690 : 890 })
    await page.goto('/')
    await expect(page.getByText('唯讀示範', { exact: false })).toBeVisible()
    await expect(page.getByText('持股總市值', { exact: false })).toBeVisible()
    if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('home.png'), fullPage: true })
    await fits(page)
    await page.getByRole('button', { name: '查看價差損益明細' }).click()
    await expect(page.getByRole('dialog')).toContainText('含息總損益走勢')
    if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('gains.png') })
    await fits(page)
    await page.keyboard.press('Escape')
    if (width < 915) {
      for (const key of ['持股市值', '累積股息', '總損益']) {
        const b = page.locator('.metricTabs').getByRole('button', { name: key })
        await b.click()
        await expect(b).toHaveAttribute('aria-pressed', 'true')
      }
      await page.locator('.stockLine').filter({ hasText: '0050' }).click()
    } else await page.getByRole('button', { name: '查看 0050' }).click()
    const modal = page.getByRole('dialog')
    await expect(modal).toContainText('元大台灣50')
    await modal.getByRole('button', { name: '股利與分割' }).click()
    if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('detail.png') })
    await fits(page)
    await page.keyboard.press('Escape')
    for (const [i, name] of ['trades', 'income', 'performance', 'settings'].entries()) {
      await page
        .locator('nav button')
        .nth(i + 1)
        .click()
      if (process.env.SHOTS) await page.screenshot({ path: info.outputPath(name + '.png') })
      await fits(page)
    }
    await page.locator('.addBtn').click()
    await expect(modal).toHaveAccessibleName('新增交易')
    if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('new.png') })
    await fits(page)
    await page.keyboard.press('Escape')
    await expect(page.getByText('從第一筆買進開始')).toBeVisible()
    await page.locator('.importBtn').click()
    await fits(page)
    expect(errors).toEqual([])
  })
}
