const REF = /^[A-Za-z0-9_]{1,24}$/
const MAX_RAW = 20_000

export default defineEventHandler(async (event) => {
  const admin = requireAdmin(event)
  const tab = requireTab(idParam(event))
  const body = await readLimitedJson(event, 2 * 1024 * 1024)
  const cells = Array.isArray(body.cells) ? body.cells : []
  if (cells.length > 20_000) throw createError({ statusCode: 413, message: '一次更新太多儲存格' })

  const db = useDb()
  const upsert = db.prepare(`
    INSERT INTO cells (tab_id, row_ref, col_ref, raw, updated_by) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (tab_id, row_ref, col_ref) DO UPDATE SET raw = excluded.raw, updated_by = excluded.updated_by,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  `)
  const remove = db.prepare('DELETE FROM cells WHERE tab_id = ? AND row_ref = ? AND col_ref = ?')
  let written = 0
  db.transaction(() => {
    for (const c of cells as Record<string, unknown>[]) {
      const row = String(c?.row ?? '')
      const col = String(c?.col ?? '')
      if (!REF.test(row) || !REF.test(col)) continue
      const raw = typeof c.raw === 'string' ? c.raw.normalize('NFC').replace(/\r\n?/g, '\n').slice(0, MAX_RAW) : ''
      if (raw === '') remove.run(tab.id, row, col)
      else upsert.run(tab.id, row, col, raw, admin.username)
      written++
    }
  })()
  return { ok: true, written }
})
