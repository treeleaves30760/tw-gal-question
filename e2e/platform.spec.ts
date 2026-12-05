import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

/** 用後台建立一把 write token，之後都走 /api/v1（跟 AI 助手一樣的路） */
async function adminToken(page: Page) {
  await page.goto('/admin/login')
  await page.getByLabel('帳號').fill('tester')
  await page.getByLabel('密碼').fill('tester-password-123')
  await page.getByRole('button', { name: '登入' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '活動' })).toBeVisible()
  const origin = new URL(page.url()).origin
  const res = await page.request.post('/api/admin/tokens', { headers: { origin }, data: { name: 'e2e', scope: 'write', expiresDays: 1 } })
  expect(res.ok()).toBeTruthy()
  return (await res.json()).token as string
}

const FORM = {
  version: 2, title: '會後回饋', meta: [], chips: [], respondent: [{ key: 'nick', label: '暱稱', type: 'text' }],
  groups: [{
    key: 'fb', title: '回饋', itemLabel: '回饋', addLabel: '再一份', min: 1, max: 1,
    fields: [
      { key: 'score', label: '整體滿意度', type: 'rating', max: 5, required: true },
      { key: 'again', label: '下次還會來嗎', type: 'radio', required: true, options: [{ value: 'y', label: '會' }, { value: 'n', label: '不會' }] },
      { key: 'why', label: '可以說說原因嗎', type: 'textarea', required: true, showIf: { field: 'again', op: 'eq', value: 'n' } },
      { key: 'pic', label: '現場照片', type: 'file', accept: 'image', maxFiles: 2 }
    ]
  }]
}

function api(request: APIRequestContext, token: string) {
  const h = { Authorization: `Bearer ${token}` }
  return {
    get: (p: string) => request.get(`/api/v1${p}`, { headers: h }),
    post: (p: string, data: unknown) => request.post(`/api/v1${p}`, { headers: h, data }),
    patch: (p: string, data: unknown) => request.patch(`/api/v1${p}`, { headers: h, data })
  }
}

// 1×1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

test('API 建立活動與表單、草稿只有主辦看得到、條件與上傳', async ({ page, request, browser }) => {
  const token = await adminToken(page)
  const v1 = api(request, token)
  expect((await v1.get('')).ok()).toBeTruthy()
  expect((await request.get('/api/v1/events')).status()).toBe(401)

  // 不合格的表單會回路徑
  const bad = await (await v1.post('/validate', { schema: { ...FORM, groups: [{ ...FORM.groups[0], fields: [{ key: 'x', label: 'x', type: 'nope' }] }] } })).json()
  expect(bad.ok).toBe(false)
  expect(bad.errors[0].path).toContain('groups[0].fields[0]')

  expect((await v1.post('/events', { slug: 'meetup-2027', title: '春季聚會', status: 'live', theme: { preset: 'letter' } })).ok()).toBeTruthy()
  expect((await v1.post('/events/meetup-2027/forms', { slug: 'feedback', schema: FORM })).ok()).toBeTruthy()

  // 草稿：訪客 404、主辦可預覽
  const guest = await browser.newContext()
  expect((await guest.request.get('/api/p/meetup-2027/feedback')).status()).toBe(404)
  await page.goto('/meetup-2027/feedback')
  await expect(page.getByText('草稿預覽')).toBeVisible()

  // 開放
  expect((await v1.patch('/events/meetup-2027/forms/feedback', { status: 'open' })).ok()).toBeTruthy()
  const g = await guest.newPage()
  await g.goto('/meetup-2027')
  await g.getByRole('link', { name: /會後回饋/ }).first().click()
  await expect(g).toHaveURL(/\/meetup-2027\/feedback$/)
  await expect(g.getByRole('heading', { level: 1, name: '會後回饋' })).toBeVisible()

  // 條件欄位：選「不會」才出現
  await expect(g.getByLabel(/可以說說原因嗎/)).toHaveCount(0)
  await g.getByRole('radio', { name: '4 分' }).check()
  await g.getByRole('radio', { name: '不會', exact: true }).check()
  await expect(g.getByLabel(/可以說說原因嗎/)).toBeVisible()
  await g.getByLabel(/可以說說原因嗎/).fill('太遠了')
  await g.getByRole('radio', { name: '會', exact: true }).check()
  await expect(g.getByLabel(/可以說說原因嗎/)).toHaveCount(0)

  // 上傳
  await g.locator('input[type="file"]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG })
  await expect(g.getByText('photo.png')).toBeVisible()

  const axe = await new AxeBuilder({ page: g }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(axe.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([])

  await g.getByRole('button', { name: /^送出/ }).click()
  await expect(g.getByRole('heading', { name: /謝謝/ })).toBeVisible()

  // 結果：隱藏欄位不存、檔案有連到這筆
  const r = await (await v1.get('/events/meetup-2027/forms/feedback/responses')).json()
  expect(r.items).toHaveLength(1)
  expect(r.items[0].raw.answers.why).toBeUndefined()
  expect(r.items[0].answers.again).toBe('會')
  expect(r.items[0].files.pic).toHaveLength(1)
  const sum = await (await v1.get('/events/meetup-2027/forms/feedback/summary')).json()
  expect(sum.groups[0].fields.find((f: { key: string }) => f.key === 'score').mean).toBe(4)

  // 唯讀 token 不能改
  const ro = await page.request.post('/api/admin/tokens', { headers: { origin: new URL(page.url()).origin }, data: { name: 'ro', scope: 'read' } })
  const roApi = api(request, (await ro.json()).token)
  expect((await roApi.patch('/events/meetup-2027/forms/feedback', { status: 'closed' })).status()).toBe(403)
  await guest.close()
})

for (const preset of ['exam', 'letter', 'minimal', 'night'] as const) {
  test(`風格 ${preset}：無障礙`, async ({ page, request }) => {
    const token = await adminToken(page)
    const v1 = api(request, token)
    await page.emulateMedia({ reducedMotion: 'reduce' }) // 標題淡入動畫跑完前 axe 會誤判對比
    const slug = `axe-${preset}`
    await v1.post('/events', { slug, title: `風格 ${preset}`, status: 'live', theme: { preset } })
    await v1.post(`/events/${slug}/forms`, { slug: 'f', schema: FORM, status: 'open' })
    for (const path of [`/${slug}`, `/${slug}/f`]) {
      await page.goto(path)
      const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
      expect(res.violations.map(v => `${path} ${v.id}: ${v.nodes.map(n => n.target).join(' | ')}`)).toEqual([])
    }
  })
}

test('首頁：說明平台、列出收件中的表單、示範可以操作', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('出一張卷')
  await page.getByRole('link', { name: /Gal同好會題目徵集/ }).first().waitFor()
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(axe.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' | ')}`)).toEqual([])
  // 四種紙共用同一份答案
  await page.locator('#paper-stack [data-preset="exam"]').getByRole('radio', { name: '不會', exact: true }).check()
  await page.getByRole('tab', { name: '夜橘海報' }).click()
  await expect(page.locator('#paper-stack [data-preset="night"]').getByRole('radio', { name: '不會', exact: true })).toBeChecked()
  await expect(page.locator('#paper-stack [data-preset="night"]').getByLabel(/差在哪裡/)).toBeVisible()
  // 公式引擎
  await page.getByLabel('CLANNAD 的狀態').selectOption('採用')
  await expect(page.locator('.mini__val').first()).toHaveText('3')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})
