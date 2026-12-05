import { MAX_FILE_MB } from '#shared/schema'

/** 上傳圖片素材（multipart，欄位 file；可加 event=<活動代號>）。回傳的 id 放進 theme.cover 或 image 欄位 */
export default defineEventHandler(async (event) => {
  const ctx = requireToken(event, 'write')
  const { data, filename, fields } = await readSingleFile(event, MAX_FILE_MB * 1024 * 1024)
  let eventId: number | null = ctx.eventId
  if (fields.event) {
    const ev = /^\d+$/.test(fields.event) ? getEvent(Number(fields.event)) : getEventBySlug(fields.event)
    if (!ev) throw createError({ statusCode: 404, message: `找不到活動「${fields.event}」` })
    assertEventAccess(ctx, ev.id)
    eventId = ev.id
  }
  const asset = storeUpload({ data, filename, kind: 'asset', accept: 'image', eventId, createdBy: ctx.actor })
  return { ...asset, url: `/api/assets/${asset.id}` }
})
