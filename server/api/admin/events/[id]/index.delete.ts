export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const ev = requireEvent(event)
  const body = await readLimitedJson(event, 4096)
  // 刪除活動會連同旗下所有表單與投稿一起消失，要求輸入完整網址代號當作確認
  if (body.confirm !== ev.slug) throw createError({ statusCode: 400, message: '請輸入活動網址代號確認刪除' })
  useDb().prepare('DELETE FROM events WHERE id = ?').run(ev.id)
  return { ok: true }
})
