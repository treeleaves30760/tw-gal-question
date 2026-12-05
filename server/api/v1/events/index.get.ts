export default defineEventHandler((event) => {
  const ctx = requireToken(event, 'read')
  return listEvents(ctx.eventId ? { ids: [ctx.eventId] } : undefined).map(v1Event)
})
