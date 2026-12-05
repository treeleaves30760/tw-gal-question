import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

test.beforeEach(async ({ page }) => {
  await page.goto('/huangjuan-2027/questions')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
})

test('投稿頁：驗證、沿用、草稿、送出', async ({ page }) => {
  await expect(page.getByRole('heading', { level: 1, name: 'Gal同好會題目徵集' })).toBeVisible()
  await expect(page.getByText('2027/2/19（五）至 2/21（日）')).toBeVisible()

  // 沒填就送出：標紅並聚焦到第一個問題
  await page.getByRole('button', { name: /^送出/ }).click()
  await expect(page.locator('[data-error="true"]').first()).toBeVisible()
  await expect(page.locator('#respondent-nickname')).toBeFocused()
  await expect(page.getByText('這一欄必填').first()).toBeVisible()

  await page.locator('#respondent-nickname').fill('測試出題人')
  const card1 = page.locator('.cards li').first()
  await card1.getByLabel(/所屬單元/).selectOption('yuzusoft')
  await card1.getByLabel(/作品名稱/).fill('千戀＊萬花')
  await card1.getByRole('radio', { name: '選擇題', exact: true }).check()
  await card1.getByRole('radio', { name: '輕微', exact: true }).check()
  await card1.getByLabel(/^題目/).fill('（　）芳乃的口頭禪是？\n(A) 嗚嗚 (B) 唔 (C) 唔嗯 (D) 呃')
  await card1.getByLabel(/^答案/).fill('C')
  await card1.getByLabel(/^註解/).fill('出處：共通線')

  // 再加一題：沿用單元與作品
  await page.getByRole('button', { name: /再加一題/ }).click()
  const card2 = page.locator('.cards li').nth(1)
  await expect(card2.getByLabel(/所屬單元/)).toHaveValue('yuzusoft')
  await expect(card2.getByLabel(/作品名稱/)).toHaveValue('千戀＊萬花')
  await expect(page.getByRole('heading', { name: /第\s*2\s*題/ })).toBeVisible()

  // 重新整理不遺失
  await page.waitForTimeout(600)
  await page.reload()
  await expect(page.getByText('接著上次的草稿繼續寫')).toBeVisible()
  await expect(page.locator('#respondent-nickname')).toHaveValue('測試出題人')
  await expect(page.locator('.cards li')).toHaveCount(2)

  // 第二題沒填完：送出時卡片標紅並捲過去
  await page.getByRole('button', { name: /^送出/ }).click()
  await expect(page.locator('.cards li').nth(1)).toHaveClass(/card--bad/)
  await expect(page.getByText('還沒填完')).toBeVisible()

  // 刪掉第二題，用復原找回來，再刪一次
  await page.getByRole('button', { name: '刪除第 2 題' }).click()
  await expect(page.locator('.cards li')).toHaveCount(1)

  // 附加題
  await page.getByRole('button', { name: '提一個包裝點子' }).click()
  await page.locator('.part--extra .cards li').first().getByRole('textbox', { name: /包裝點子/ }).fill('做成牛皮紙信封，蓋「閱」字章')

  await page.getByRole('button', { name: /^送出 1 題/ }).click()
  await expect(page.getByRole('heading', { name: '收到 2 筆，謝謝出題！' })).toBeVisible()
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('gq-draft')).length)).toBe(0)

  // 再出一批：暱稱保留，題目清空
  await page.getByRole('button', { name: '再出一批' }).click()
  await expect(page.locator('#respondent-nickname')).toHaveValue('測試出題人')
  await expect(page.locator('.cards li').first().getByLabel(/^題目/)).toHaveValue('')
})

test('送出失敗：保留內容並可複製成文字', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.locator('#respondent-nickname').fill('離線的人')
  const card = page.locator('.cards li').first()
  await card.getByLabel(/所屬單元/).selectOption('other')
  await card.getByLabel(/單元名稱/).fill('Navel')
  await card.getByLabel(/作品名稱/).fill('月に寄りそう乙女の作法')
  await card.getByRole('radio', { name: '是非題', exact: true }).check()
  await card.getByRole('radio', { name: '無', exact: true }).check()
  await card.getByLabel(/^題目/).fill('（　）露娜是女僕。')
  await card.getByLabel(/^答案/).fill('X')
  await card.getByLabel(/^註解/).fill('她是大小姐')
  await page.route('**/submit', route => route.abort())
  await page.getByRole('button', { name: /^送出/ }).click()
  await expect(page.locator('#failure')).toContainText('沒有送出')
  await expect(card.getByLabel(/^答案/)).toHaveValue('X')
  await page.getByRole('button', { name: '複製成文字' }).click()
  await expect(page.getByText('已複製')).toBeVisible()
  const text = await page.evaluate(() => navigator.clipboard.readText())
  expect(text).toContain('其他單元：Navel')
  expect(text).toContain('露娜是女僕')
})

test('無障礙與版面', async ({ page }) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(results.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([])
})
