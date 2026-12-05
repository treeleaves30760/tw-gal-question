import { createError } from 'h3'
import { cleanFieldValue, cleanText, isBlock, type Answers } from '#shared/schema'
import { STATUS_VALUES } from '#shared/status'

/**
 * 改一筆回應：審稿狀態、備註、欄位內容。後台與 API 共用。
 * answers 是 { 欄位代號: 值 } 的部分更新；scope 決定改的是這筆本身還是投稿人欄位。
 */
export function editItem(id: number, body: Record<string, unknown>, actor: string, opts: { eventId?: number | null } = {}) {
  const db = useDb()
  const item = db.prepare(`
    SELECT i.id, i.form_id, i.group_key, i.data_json, i.submission_id, s.respondent_json
    FROM items i JOIN submissions s ON s.id = i.submission_id WHERE i.id = ?
  `).get(id) as { id: number, form_id: number, group_key: string, data_json: string, submission_id: number, respondent_json: string } | undefined
  if (!item) throw createError({ statusCode: 404, message: '找不到這一筆' })
  const form = getForm(item.form_id)!
  if (opts.eventId != null && form.eventId !== opts.eventId) throw createError({ statusCode: 403, message: '這個 token 只能操作指定的活動' })

  db.transaction(() => {
    if (body.status !== undefined) {
      if (!STATUS_VALUES.includes(String(body.status))) throw createError({ statusCode: 400, message: `status 只能是 ${STATUS_VALUES.join('、')}` })
      db.prepare('UPDATE items SET status = ? WHERE id = ?').run(body.status, id)
    }
    if (body.note !== undefined) {
      db.prepare('UPDATE items SET note = ? WHERE id = ?').run(cleanText(body.note, true).slice(0, 4000), id)
    }
    if (body.answers && typeof body.answers === 'object') {
      const scope = body.scope === 'respondent' ? 'respondent' : 'item'
      const fields = scope === 'respondent'
        ? form.schema.respondent
        : form.schema.groups.find(g => g.key === item.group_key)?.fields ?? []
      const current = JSON.parse(scope === 'respondent' ? item.respondent_json : item.data_json) as Answers
      const input = body.answers as Answers
      const touched = new Set(Object.keys(input).map(k => (k.endsWith('__other') ? k.slice(0, -7) : k)))
      for (const key of touched) {
        const field = fields.find(f => f.key === key)
        if (!field || isBlock(field)) continue
        // 附件只能由填表的人上傳，後台不改
        if (field.type === 'file') continue
        const { value, error } = cleanFieldValue(field, { ...current, ...input })
        if (error) throw createError({ statusCode: 400, message: `「${field.label}」：${error}` })
        Object.assign(current, value)
      }
      if (scope === 'respondent') {
        db.prepare('UPDATE submissions SET respondent_json = ? WHERE id = ?').run(JSON.stringify(current), item.submission_id)
      } else {
        db.prepare('UPDATE items SET data_json = ? WHERE id = ?').run(JSON.stringify(current), id)
      }
    }
    db.prepare("UPDATE items SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_by = ? WHERE id = ?").run(actor, id)
  })()

  return { form, rows: listItems(item.form_id).filter(i => i.submissionId === item.submission_id) }
}
