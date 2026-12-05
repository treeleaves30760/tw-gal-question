export default defineEventHandler((event) => {
  requireAdmin(event)
  return adminEventView(requireEvent(event))
})
