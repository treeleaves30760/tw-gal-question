import { test, expect, type Page } from '@playwright/test'

async function seed(page: Page) {
  const res = await page.request.post('/api/p/huangjuan-2027/questions/submit', {
    headers: { origin: new URL(page.url() || 'http://localhost:3123').origin },
    data: {
      respondent: { nickname: '種子' },
      groups: {
        questions: [
          { unit: 'makura', work: 'サクラノ詩', kind: 'short', spoiler: 'heavy', question: '直哉的右手怎麼了？', answer: '受傷', note: '第一章' },
          { unit: 'key', work: 'CLANNAD', kind: 'choice', spoiler: 'none', question: '團子大家族有幾個？', answer: '很多', note: 'OP' }
        ]
      }
    }
  })
  expect(res.ok()).toBeTruthy()
}

async function login(page: Page) {
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/admin\/login/)
  await page.getByLabel('帳號').fill('tester')
  await page.getByLabel('密碼').fill('wrong-password')
  await page.getByRole('button', { name: '登入' }).click()
  await expect(page.getByText('帳號或密碼不正確')).toBeVisible()
  await page.getByLabel('密碼').fill('tester-password-123')
  await page.getByRole('button', { name: '登入' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '活動' })).toBeVisible()
}

test('後台需要登入', async ({ request }) => {
  const res = await request.get('/api/admin/events')
  expect(res.status()).toBe(401)
})

test('試算表：看資料、改狀態、寫公式、統計分頁跟著算', async ({ page }) => {
  await page.goto('/')
  await seed(page)
  await login(page)
  await page.getByRole('link', { name: 'Gal同好會題目徵集' }).first().click()
  await expect(page.locator('.fbar')).toBeVisible()
  await expect(page.locator('.grid__cell', { hasText: 'サクラノ詩' })).toBeVisible()

  // K2 狀態改成採用（點格子、Enter 開選單、選擇）
  const statusCell = page.locator('.grid__row').first().locator('.grid__cell').nth(10)
  await statusCell.click()
  await expect(page.locator('.fbar__addr')).toHaveText('K2')
  await page.keyboard.press('Enter')
  await page.locator('.grid__choose').selectOption('accepted')
  await expect(statusCell).toHaveText('採用')

  // 統計分頁的公式跟著變
  await page.getByRole('tab', { name: '統計' }).click()
  await expect(page.locator('.grid__row').nth(2).locator('.grid__cell').nth(1)).toHaveText('1')
  await expect(page.locator('.grid__row').nth(2).locator('.grid__cell').nth(2)).toHaveText('1')

  // 在空白格寫公式（照 Google 試算表的寫法，不用自己加引號）
  await page.locator('.grid__row').nth(15).locator('.grid__cell').nth(0).click()
  await page.keyboard.type('=COUNTA(題目!E2:E100)&"題"')
  await page.keyboard.press('Enter')
  await expect(page.locator('.grid__row').nth(15).locator('.grid__cell').nth(0)).toHaveText('2題')

  // 重新載入後還在
  await page.reload()
  await page.getByRole('tab', { name: '統計' }).click()
  await expect(page.locator('.grid__row').nth(15).locator('.grid__cell').nth(0)).toHaveText('2題')

  // 展開整列
  await page.getByRole('tab', { name: /題目/ }).click()
  await page.locator('.grid__num').first().click()
  await expect(page.getByRole('dialog').getByRole('textbox', { name: /^題目/ })).toHaveValue('直哉的右手怎麼了？')
  await page.getByRole('dialog').getByRole('button', { name: '待修改' }).click()
  await expect(page.locator('.grid__row').first().locator('.grid__cell').nth(10)).toHaveText('待修改')
})
