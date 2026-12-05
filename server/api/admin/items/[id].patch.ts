export default defineEventHandler(async (event) => {
  const admin = requireAdmin(event)
  const body = await readLimitedJson(event, 128 * 1024)
  return editItem(idParam(event), body, admin.username).rows
})
