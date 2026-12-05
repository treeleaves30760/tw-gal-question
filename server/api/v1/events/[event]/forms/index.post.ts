/** body: { slug, schema? | template? | copyFrom?, title?, status?, closesAt? } */
export default defineEventHandler(async (event) => {
  const ctx = requireToken(event, 'write')
  const ev = eventFromParam(event, ctx)
  const body = await readLimitedJson(event, 256 * 1024)
  const { form, warnings } = createFormFromBody(ev, body)
  setResponseStatus(event, 201)
  return { ...v1Form(form, true), warnings }
})
