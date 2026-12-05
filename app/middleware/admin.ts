export default defineNuxtRouteMiddleware(async (to) => {
  const { me, load } = useAdmin()
  if (!me.value) await load()
  if (!me.value) return navigateTo({ path: '/admin/login', query: { next: to.fullPath } })
})
