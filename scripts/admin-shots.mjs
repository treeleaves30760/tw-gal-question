// 後台視覺檢查：登入後截表單列表、試算表、展開列、統計分頁、編輯器。
import { chromium } from '@playwright/test'
const base = process.env.BASE_URL || 'http://localhost:3000'
const out = process.argv[2] || 'shots'
const user = process.env.ADMIN_USER || 'admin'
const pass = process.env.ADMIN_PASS || 'devpassword123'
const browser = await chromium.launch()
for (const scheme of ['light', 'dark']) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: scheme })
  await page.goto(`${base}/admin/login`)
  await page.getByLabel('帳號').fill(user)
  await page.getByLabel('密碼').fill(pass)
  await page.getByRole('button', { name: '登入' }).click()
  await page.waitForURL(/\/admin$/)
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${out}/admin-list-${scheme}.png` })
  await page.locator('.row__link').first().click()
  await page.waitForSelector('.grid__row')
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${out}/admin-sheet-${scheme}.png` })
  await page.locator('.grid__num').nth(1).click()
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${out}/admin-drawer-${scheme}.png` })
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: '統計' }).click()
  await page.waitForTimeout(300)
  await page.locator('.grid__row').nth(1).locator('.grid__cell').nth(1).click()
  await page.screenshot({ path: `${out}/admin-stats-${scheme}.png` })
  if (scheme === 'light') {
    await page.goto(page.url().replace(/\/?$/, '/edit'))
    await page.waitForTimeout(800)
    await page.screenshot({ path: `${out}/admin-edit-${scheme}.png` })
  }
  await page.close()
}
await browser.close()
