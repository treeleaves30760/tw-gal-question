export default defineEventHandler((event) => {
  requireAdmin(event)
  return useDb().prepare('SELECT id, username, display_name AS displayName, created_at AS createdAt, last_login_at AS lastLoginAt FROM admins ORDER BY id').all()
})
