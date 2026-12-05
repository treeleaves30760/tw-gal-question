export default defineEventHandler((event) => {
  const admin = requireAdmin(event)
  const id = Number(getRouterParam(event, 'id'))
  if (id === admin.id) throw createError({ statusCode: 400, message: '不能刪除自己的帳號' })
  const db = useDb()
  const n = (db.prepare('SELECT COUNT(*) AS n FROM admins').get() as { n: number }).n
  if (n <= 1) throw createError({ statusCode: 400, message: '至少要保留一個管理員' })
  db.prepare('DELETE FROM admins WHERE id = ?').run(id)
  return { ok: true }
})
