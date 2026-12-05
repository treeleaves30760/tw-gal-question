/** 主辦上傳的公開素材（封面、表單圖片）。附件不從這裡出去。 */
export default defineEventHandler((event) => {
  const u = getUpload(String(getRouterParam(event, 'id') ?? ''))
  if (!u || u.kind !== 'asset') throw createError({ statusCode: 404, message: '找不到這張圖' })
  return sendUpload(event, u, 'public')
})
