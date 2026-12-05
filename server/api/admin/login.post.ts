export default defineEventHandler(async (event) => {
  enforceSameOrigin(event)
  enforceRateLimit(event, 'login', 8, 10 * 60_000)
  const body = await readLimitedJson(event, 4096)
  const username = String(body.username ?? '').trim()
  const password = String(body.password ?? '')
  if (!username || !password) throw createError({ statusCode: 400, message: '請輸入帳號與密碼' })

  const row = useDb().prepare('SELECT id, pw_hash FROM admins WHERE username = ?').get(username) as { id: number, pw_hash: string } | undefined
  const ok = row ? await verifyPassword(password, row.pw_hash) : await dummyVerify(password)
  if (!row || !ok) throw createError({ statusCode: 401, message: '帳號或密碼不正確' })

  startSession(event, row.id)
  return { ok: true }
})
