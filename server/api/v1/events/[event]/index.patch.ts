export default defineEventHandler(async (event) => {
  const ctx = requireToken(event, 'write')
  const ev = eventFromParam(event, ctx)
  const body = await readLimitedJson(event, 64 * 1024)
  const { event: updated, warnings } = patchEvent(ev, body)
  return { ...v1Event(updated), warnings }
})
