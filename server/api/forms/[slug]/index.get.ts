export default defineEventHandler(event => publicForm(getFormBySlug(String(getRouterParam(event, 'slug') || ''))))
