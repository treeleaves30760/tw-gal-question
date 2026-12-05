export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const ev = requireEvent(event)
  const body = await readLimitedJson(event, 256 * 1024)
  const { form, warnings } = createFormFromBody(ev, body)
  return { id: form.id, warnings }
})
