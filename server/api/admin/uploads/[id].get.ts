/** 後台看填表者上傳的附件（需要登入；不公開） */
export default defineEventHandler((event) => {
  if (!currentAdmin(event)) throw createError({ statusCode: 401, message: '請先登入' })
  const u = getUpload(String(getRouterParam(event, 'id') ?? ''))
  if (!u) throw createError({ statusCode: 404, message: '找不到這個檔案' })
  return sendUpload(event, u, 'private')
})
