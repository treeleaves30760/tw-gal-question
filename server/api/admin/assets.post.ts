import { MAX_FILE_MB } from '#shared/schema'

/** 主辦上傳素材（活動封面、表單裡的圖片）；只收圖片，公開可讀 */
export default defineEventHandler(async (event) => {
  const admin = requireAdmin(event)
  enforceRateLimit(event, 'asset', 60, 600_000)
  const { data, filename, fields } = await readSingleFile(event, MAX_FILE_MB * 1024 * 1024)
  const eventId = fields.eventId ? Number(fields.eventId) : null
  return storeUpload({ data, filename, kind: 'asset', accept: 'image', eventId: eventId && getEvent(eventId) ? eventId : null, createdBy: admin.username })
})
