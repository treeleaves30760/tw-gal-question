export default defineEventHandler(async (event) => {
  const ctx = requireToken(event, 'write')
  if (ctx.eventId !== null) throw createError({ statusCode: 403, message: '這個 token 限定單一活動，不能建立新活動' })
  const body = await readLimitedJson(event, 64 * 1024)
  const { event: ev, warnings } = createEventFromBody(body)
  setResponseStatus(event, 201)
  return { ...v1Event(ev), warnings }
})
