import { cleanText } from '#shared/schema'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readLimitedJson(event, 4096)
  const username = cleanText(body.username, false)
  const displayName = cleanText(body.displayName, false) || username
  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username)) throw createError({ statusCode: 400, message: '帳號只能用英數字與 _ . -（3–32 字）' })
  const weak = validatePasswordStrength(body.password)
  if (weak) throw createError({ statusCode: 400, message: weak })
  const db = useDb()
  if (db.prepare('SELECT 1 FROM admins WHERE username = ?').get(username)) throw createError({ statusCode: 409, message: '這個帳號已經存在' })
  const info = db.prepare('INSERT INTO admins (username, display_name, pw_hash) VALUES (?, ?, ?)')
    .run(username, displayName.slice(0, 40), await hashPassword(String(body.password)))
  return { id: Number(info.lastInsertRowid) }
})
