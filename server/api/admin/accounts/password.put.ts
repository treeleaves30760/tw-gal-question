export default defineEventHandler(async (event) => {
  const admin = requireAdmin(event)
  enforceRateLimit(event, 'password', 8, 10 * 60_000)
  const body = await readLimitedJson(event, 4096)
  const db = useDb()
  const row = db.prepare('SELECT pw_hash FROM admins WHERE id = ?').get(admin.id) as { pw_hash: string }
  if (!await verifyPassword(String(body.current ?? ''), row.pw_hash)) throw createError({ statusCode: 400, message: '目前的密碼不正確' })
  const weak = validatePasswordStrength(body.next)
  if (weak) throw createError({ statusCode: 400, message: weak })
  db.prepare('UPDATE admins SET pw_hash = ? WHERE id = ?').run(await hashPassword(String(body.next)), admin.id)
  // 改密碼後讓其他裝置上的登入全部失效，只保留目前這一個
  const token = getCookie(event, SESSION_COOKIE)
  db.prepare('DELETE FROM sessions WHERE admin_id = ?').run(admin.id)
  if (token) startSession(event, admin.id)
  return { ok: true }
})
