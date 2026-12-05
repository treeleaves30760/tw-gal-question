export default defineEventHandler((event) => {
  const admin = currentAdmin(event)
  if (!admin) throw createError({ statusCode: 401, message: '請先登入' })
  return admin
})
