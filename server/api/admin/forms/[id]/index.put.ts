import { validateSchema } from '#shared/schema'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const form = requireForm(event)
  const body = await readLimitedJson(event, 256 * 1024)
  const db = useDb()

  db.transaction(() => {
    if (body.slug !== undefined && body.slug !== form.slug) {
      const slug = assertSlug(body.slug)
      if (getFormBySlug(slug)) throw createError({ statusCode: 409, message: '這個網址代號已經被用了' })
      db.prepare('UPDATE forms SET slug = ? WHERE id = ?').run(slug, form.id)
    }
    if (body.status !== undefined) {
      if (body.status !== 'open' && body.status !== 'closed') throw createError({ statusCode: 400, message: '狀態不正確' })
      db.prepare('UPDATE forms SET status = ? WHERE id = ?').run(body.status, form.id)
    }
    if (body.isDefault === true) {
      db.prepare('UPDATE forms SET is_default = (id = ?)').run(form.id)
    }
    if (body.schema !== undefined) {
      const checked = validateSchema(body.schema)
      if (!checked.ok) throw createError({ statusCode: 400, message: checked.error })
      db.prepare('UPDATE forms SET schema_json = ?, title = ? WHERE id = ?')
        .run(JSON.stringify(checked.schema), checked.schema.title, form.id)
      syncResponseTabs(db, form.id, checked.schema)
    }
    db.prepare("UPDATE forms SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(form.id)
  })()

  return getForm(form.id)
})
