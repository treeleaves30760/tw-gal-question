export default defineEventHandler((event) => {
  requireToken(event, 'read')
  return apiFormat()
})
