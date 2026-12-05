export default defineEventHandler((event) => {
  requireAdmin(event)
  const form = requireForm(event)
  const db = useDb()
  const tabs = (db.prepare('SELECT id, kind, group_key AS groupKey, name, position, meta_json FROM tabs WHERE form_id = ? ORDER BY position, id')
    .all(form.id) as { id: number, kind: 'responses' | 'free', groupKey: string | null, name: string, position: number, meta_json: string }[])
    .map(({ meta_json, ...t }) => ({ ...t, meta: JSON.parse(meta_json) as Record<string, unknown> }))
  const cells = db.prepare(`
    SELECT c.tab_id AS tabId, c.row_ref AS row, c.col_ref AS col, c.raw FROM cells c JOIN tabs t ON t.id = c.tab_id
    WHERE t.form_id = ?
  `).all(form.id)
  const files = uploadsForForm(form.id)
  return { form, tabs, items: listItems(form.id), cells, files, fetchedAt: new Date().toISOString() }
})
