export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readLimitedJson(event, 64 * 1024)
  return createEventFromBody(body)
})
