/** body: { schema?, status?, closesAt?, slug?, position? }；schema 是整份取代 */
export default defineEventHandler(async (event) => {
  const ctx = requireToken(event, 'write')
  const { form } = formFromParam(event, ctx)
  const body = await readLimitedJson(event, 256 * 1024)
  const { form: updated, warnings } = patchForm(form, body)
  return { ...v1Form(updated, true), warnings }
})
