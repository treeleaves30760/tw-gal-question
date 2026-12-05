export default defineEventHandler((event) => {
  requireAdmin(event)
  return listEvents().map(adminEventView)
})
