export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const form = requireForm(event)
  const body = await readLimitedJson(event, 4096)
  // 刪除表單會連同所有投稿一起消失，要求輸入完整網址代號當作確認
  if (body.confirm !== form.slug) throw createError({ statusCode: 400, message: '請輸入網址代號確認刪除' })
  if (form.isDefault) throw createError({ statusCode: 400, message: '首頁表單不能刪除，請先把別的表單設為首頁' })
  useDb().prepare('DELETE FROM forms WHERE id = ?').run(form.id)
  return { ok: true }
})
