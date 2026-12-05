export default defineEventHandler((event) => {
  const isAdmin = Boolean(currentAdmin(event))
  const { event: ev, form } = resolvePublic(String(getRouterParam(event, 'event') ?? ''), String(getRouterParam(event, 'form') ?? ''), isAdmin)
  return publicForm(form!, ev, { preview: isAdmin })
})
