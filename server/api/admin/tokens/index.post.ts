import { cleanText } from '#shared/schema'

export default defineEventHandler(async (event) => {
  const admin = requireAdmin(event)
  const body = await readLimitedJson(event, 4096)
  const name = cleanText(body.name, false).slice(0, 40)
  if (!name) throw createError({ statusCode: 400, message: '幫 token 取個名字，例如「Claude 筆電」' })
  const scope = body.scope === 'read' ? 'read' : 'write'
  let eventId: number | null = null
  if (body.eventId !== undefined && body.eventId !== null && body.eventId !== '') {
    const ev = getEvent(Number(body.eventId))
    if (!ev) throw createError({ statusCode: 404, message: '找不到這個活動' })
    eventId = ev.id
  }
  const days = Number(body.expiresDays)
  const expiresDays = Number.isFinite(days) && days > 0 ? Math.min(365, Math.trunc(days)) : null
  return createToken({ name, scope, eventId, adminId: admin.id, expiresDays })
})
