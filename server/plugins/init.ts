export default defineNitroPlugin(async () => {
  useDb()
  await bootstrapAdmin()
})
