export default defineEventHandler((event) => {
  const ctx = requireToken(event, 'read')
  return summarizeForm(formFromParam(event, ctx).form)
})
