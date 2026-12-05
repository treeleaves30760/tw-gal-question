export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const form = requireForm(event)
  const body = await readLimitedJson(event, 256 * 1024)
  const { form: updated, warnings } = patchForm(form, body)
  return { ...updated, accepting: isAccepting(updated), warnings }
})
