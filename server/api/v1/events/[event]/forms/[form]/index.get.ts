export default defineEventHandler((event) => {
  const ctx = requireToken(event, 'read')
  return v1Form(formFromParam(event, ctx).form, true)
})
