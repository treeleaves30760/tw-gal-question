export default defineNitroPlugin(async () => {
  useDb()
  await bootstrapAdmin()
  // 每小時清一次沒被認領的附件
  const sweep = () => {
    try { sweepUploads() } catch (e) { console.error('[uploads] 清理失敗', e) }
  }
  sweep()
  setInterval(sweep, 3600_000).unref()
})
