export default defineEventHandler((event) => {
  requireAdmin(event)
  useDb().prepare("UPDATE api_tokens SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND revoked_at IS NULL").run(idParam(event))
  return { ok: true }
})
