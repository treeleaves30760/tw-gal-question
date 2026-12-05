import { MAX_FILE_MB, fileLimit } from '#shared/schema'

/** 填表的人上傳附件。檔案先放著，送出投稿時才被認領；沒送出的 24 小時後清掉。 */
export default defineEventHandler(async (event) => {
  enforceSameOrigin(event)
  enforceRateLimit(event, 'upload:burst', 20, 60_000)
  enforceRateLimit(event, 'upload:hour', 120, 3_600_000)
  const isAdmin = Boolean(currentAdmin(event))
  const { event: ev, form } = resolvePublic(String(getRouterParam(event, 'event') ?? ''), String(getRouterParam(event, 'form') ?? ''), isAdmin)
  if (!form || ev.status === 'archived' || (!isAccepting(form) && !(isAdmin && form.status === 'draft'))) {
    throw createError({ statusCode: 410, message: '這份表單已經截止' })
  }
  const key = String(getQuery(event).field ?? '')
  const field = [...form.schema.respondent, ...form.schema.groups.flatMap(g => g.fields)].find(f => f.key === key && f.type === 'file')
  if (!field) throw createError({ statusCode: 400, message: '這個欄位不收檔案' })
  const limit = fileLimit(field)
  const { data, filename } = await readSingleFile(event, Math.min(limit.mb, MAX_FILE_MB) * 1024 * 1024)
  return storeUpload({ data, filename, kind: 'attachment', accept: limit.accept, eventId: ev.id, formId: form.id, fieldKey: field.key })
})
