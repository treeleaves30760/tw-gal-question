import { cleanText, fieldMax, otherKey, type Answers } from '#shared/schema'
import { STATUS_VALUES } from '#shared/status'

export default defineEventHandler(async (event) => {
  const admin = requireAdmin(event)
  const id = idParam(event)
  const db = useDb()
  const item = db.prepare(`
    SELECT i.id, i.form_id, i.group_key, i.data_json, i.submission_id, s.respondent_json
    FROM items i JOIN submissions s ON s.id = i.submission_id WHERE i.id = ?
  `).get(id) as { id: number, form_id: number, group_key: string, data_json: string, submission_id: number, respondent_json: string } | undefined
  if (!item) throw createError({ statusCode: 404, message: '找不到這一列' })
  const form = getForm(item.form_id)!
  const body = await readLimitedJson(event, 128 * 1024)

  db.transaction(() => {
    if (body.status !== undefined) {
      if (!STATUS_VALUES.includes(String(body.status))) throw createError({ statusCode: 400, message: '狀態不正確' })
      db.prepare('UPDATE items SET status = ? WHERE id = ?').run(body.status, id)
    }
    if (body.note !== undefined) {
      db.prepare('UPDATE items SET note = ? WHERE id = ?').run(cleanText(body.note, true).slice(0, 4000), id)
    }
    // 修改欄位內容：answers 是 { 欄位代號: 值 } 的部分更新；scope 決定改的是卡片本身還是投稿人欄位
    if (body.answers && typeof body.answers === 'object') {
      const scope = body.scope === 'respondent' ? 'respondent' : 'item'
      const fields = scope === 'respondent'
        ? form.schema.respondent
        : form.schema.groups.find(g => g.key === item.group_key)?.fields ?? []
      const current = JSON.parse(scope === 'respondent' ? item.respondent_json : item.data_json) as Answers
      for (const [key, value] of Object.entries(body.answers as Record<string, unknown>)) {
        const base = key.endsWith('__other') ? key.slice(0, -7) : key
        const field = fields.find(f => f.key === base)
        if (!field) continue
        if (field.type === 'checkbox') {
          const allowed = new Set((field.options ?? []).map(o => o.value))
          current[key] = Array.isArray(value) ? value.filter(v => typeof v === 'string' && allowed.has(v)) : []
        } else if (key === otherKey(base) || field.type === 'text' || field.type === 'textarea') {
          current[key] = cleanText(value, field.type === 'textarea').slice(0, fieldMax(field))
        } else {
          const v = cleanText(value, false)
          if (v && !field.options?.some(o => o.value === v)) throw createError({ statusCode: 400, message: `「${field.label}」沒有這個選項` })
          current[key] = v
        }
      }
      if (scope === 'respondent') {
        db.prepare('UPDATE submissions SET respondent_json = ? WHERE id = ?').run(JSON.stringify(current), item.submission_id)
      } else {
        db.prepare('UPDATE items SET data_json = ? WHERE id = ?').run(JSON.stringify(current), id)
      }
    }
    db.prepare("UPDATE items SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_by = ? WHERE id = ?").run(admin.username, id)
  })()

  return listItems(item.form_id).filter(i => i.submissionId === item.submission_id)
})
