/** 改審稿狀態、備註或內容：{ status?, note?, answers?, scope?: 'item' | 'respondent' } */
export default defineEventHandler(async (event) => {
  const ctx = requireToken(event, 'write')
  const body = await readLimitedJson(event, 128 * 1024)
  const { form, rows } = editItem(idParam(event), body, ctx.actor, { eventId: ctx.eventId })
  const files = attachmentsBySubmission(form.id)
  const row = rows.find(r => r.id === idParam(event))!
  return itemView(form, row, files, id => `/api/admin/uploads/${id}`)
})
