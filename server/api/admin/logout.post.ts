export default defineEventHandler((event) => {
  enforceSameOrigin(event)
  endSession(event)
  return { ok: true }
})
