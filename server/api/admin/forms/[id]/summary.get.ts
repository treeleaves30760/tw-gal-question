export default defineEventHandler((event) => {
  requireAdmin(event)
  return summarizeForm(requireForm(event))
})
