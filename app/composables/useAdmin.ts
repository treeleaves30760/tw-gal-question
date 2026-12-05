export interface Me { id: number, username: string, displayName: string }

export function useAdmin() {
  const me = useState<Me | null>('admin-me', () => null)
  async function load() {
    try { me.value = await $fetch<Me>('/api/admin/me') } catch { me.value = null }
    return me.value
  }
  async function logout() {
    await $fetch('/api/admin/logout', { method: 'POST' }).catch(() => {})
    me.value = null
    await navigateTo('/admin/login')
  }
  return { me, load, logout }
}

/** 後台 API 錯誤訊息：伺服器給的中文訊息優先，沒有就給通用說法 */
export function errorText(err: unknown, fallback = '操作沒有完成，請再試一次') {
  const e = err as { data?: { message?: string }, statusCode?: number }
  if (e?.data?.message) return e.data.message
  if (e?.statusCode === 401) return '登入已經過期，請重新登入'
  return fallback
}
