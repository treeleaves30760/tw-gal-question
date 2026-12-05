export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const ev = requireEvent(event)
  const body = await readLimitedJson(event, 64 * 1024)
  const { event: updated, warnings } = patchEvent(ev, body)
  return { event: adminEventView(updated), warnings }
})
