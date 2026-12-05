export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const form = requireForm(event)
  const body = await readLimitedJson(event, 4096)
  const db = useDb()
  const name = uniqueTabName(db, form.id, String(body.name || '工作表'))
  const pos = (db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM tabs WHERE form_id = ?').get(form.id) as { p: number }).p
  const info = db.prepare("INSERT INTO tabs (form_id, kind, name, position, meta_json) VALUES (?, 'free', ?, ?, ?)")
    .run(form.id, name, pos, JSON.stringify({ rows: 50, cols: 12 }))
  return { id: Number(info.lastInsertRowid), name }
})
