export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const tab = requireTab(idParam(event))
  const body = await readLimitedJson(event, 64 * 1024)
  const db = useDb()
  db.transaction(() => {
    if (body.name !== undefined) {
      if (tab.kind === 'responses') throw createError({ statusCode: 400, message: '回應分頁的名稱跟著表單區塊標題，請到表單編輯改' })
      const name = uniqueTabName(db, tab.form_id, String(body.name), tab.id)
      renameTab(db, tab.form_id, tab.id, tab.name, name)
    }
    if (body.meta !== undefined) {
      db.prepare('UPDATE tabs SET meta_json = ? WHERE id = ?').run(JSON.stringify(cleanTabMeta(tab.kind, body.meta)), tab.id)
    }
  })()
  const next = requireTab(tab.id)
  return { id: next.id, name: next.name, meta: JSON.parse(next.meta_json) }
})
