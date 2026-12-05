/** 舊網址 /f/<代號> 轉到新的 /<活動>/<表單> */
export default defineEventHandler((event) => {
  const form = getFormByLegacySlug(String(getRouterParam(event, 'slug') ?? ''))
  if (!form) throw createError({ statusCode: 404, message: '找不到這份表單' })
  return sendRedirect(event, `/${form.eventSlug}/${form.slug}`, 301)
})
