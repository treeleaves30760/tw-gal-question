export default defineEventHandler((event) => {
  const isAdmin = Boolean(currentAdmin(event))
  const { event: ev } = resolvePublic(String(getRouterParam(event, 'event') ?? ''), null, isAdmin)
  return publicEvent(ev, { preview: isAdmin })
})
