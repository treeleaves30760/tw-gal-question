export default defineEventHandler((event) => {
  requireAdmin(event)
  const tab = requireTab(idParam(event))
  if (tab.kind !== 'free') throw createError({ statusCode: 400, message: '回應分頁不能刪除' })
  useDb().prepare('DELETE FROM tabs WHERE id = ?').run(tab.id)
  return { ok: true }
})
