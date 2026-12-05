<script setup lang="ts">
definePageMeta({ middleware: 'admin' })
useHead({ title: '管理員｜題目徵集後台' })
interface Account { id: number, username: string, displayName: string, createdAt: string, lastLoginAt: string | null }
const { me } = useAdmin()
const { data: accounts, refresh } = await useFetch<Account[]>('/api/admin/accounts')
const msg = ref('')
const err = ref('')

const add = reactive({ username: '', displayName: '', password: '' })
async function create() {
  err.value = ''; msg.value = ''
  try {
    await $fetch('/api/admin/accounts', { method: 'POST', body: { ...add } })
    msg.value = `已新增 ${add.username}，請把密碼私下交給對方`
    Object.assign(add, { username: '', displayName: '', password: '' })
    await refresh()
  } catch (e) { err.value = errorText(e) }
}
async function remove(a: Account) {
  err.value = ''; msg.value = ''
  if (!window.confirm(`確定要刪除 ${a.username}？對方會立刻被登出。`)) return
  try { await $fetch(`/api/admin/accounts/${a.id}`, { method: 'DELETE' }); msg.value = `已刪除 ${a.username}`; await refresh() } catch (e) { err.value = errorText(e) }
}
const pw = reactive({ current: '', next: '' })
async function changePassword() {
  err.value = ''; msg.value = ''
  try {
    await $fetch('/api/admin/accounts/password', { method: 'PUT', body: { ...pw } })
    msg.value = '密碼已更新，其他裝置上的登入都已登出'
    Object.assign(pw, { current: '', next: '' })
  } catch (e) { err.value = errorText(e) }
}
const fmt = (iso: string | null) => iso ? new Date(iso).toLocaleString('zh-TW', { dateStyle: 'medium', timeStyle: 'short' }) : '還沒登入過'
</script>

<template>
  <AdminShell>
    <main class="page">
      <h1>管理員</h1>
      <p class="lede">管理員可以看到所有投稿、修改內容與狀態。帳號不會公開，也沒有自助註冊。</p>
      <p v-if="msg" class="ok" role="status">{{ msg }}</p>
      <p v-if="err" class="err" role="alert">{{ err }}</p>

      <table class="tbl">
        <thead><tr><th scope="col">帳號</th><th scope="col">顯示名稱</th><th scope="col">最近登入</th><th scope="col"><span class="sr-only">動作</span></th></tr></thead>
        <tbody>
          <tr v-for="a in accounts" :key="a.id">
            <td>{{ a.username }}<span v-if="me?.id === a.id" class="you">（你）</span></td>
            <td>{{ a.displayName }}</td>
            <td>{{ fmt(a.lastLoginAt) }}</td>
            <td class="act"><button v-if="me?.id !== a.id" type="button" class="btn btn--ghost btn--sm" @click="remove(a)">刪除</button></td>
          </tr>
        </tbody>
      </table>

      <div class="forms">
        <form class="box" @submit.prevent="create">
          <h2>新增管理員</h2>
          <label>帳號<input v-model="add.username" required autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="英數字 3–32 字"></label>
          <label>顯示名稱<input v-model="add.displayName" autocomplete="off" placeholder="後台顯示用，可留空"></label>
          <label>初始密碼<input v-model="add.password" type="password" required autocomplete="new-password" placeholder="至少 10 個字元"></label>
          <button class="btn btn--red" type="submit">新增</button>
        </form>
        <form class="box" @submit.prevent="changePassword">
          <h2>修改我的密碼</h2>
          <label>目前密碼<input v-model="pw.current" type="password" required autocomplete="current-password"></label>
          <label>新密碼<input v-model="pw.next" type="password" required autocomplete="new-password" placeholder="至少 10 個字元"></label>
          <button class="btn" type="submit">更新密碼</button>
        </form>
      </div>
    </main>
  </AdminShell>
</template>

<style scoped>
.page { max-width: 880px; margin: 0 auto; padding: 36px clamp(16px, 3vw, 32px) 80px; }
h1 { font-size: 2rem; letter-spacing: .08em; }
.lede { color: var(--pencil); margin: .4rem 0 1.4rem; }
.ok { color: var(--ok); font-weight: 700; margin-bottom: 1rem; }
.err { color: var(--red); font-weight: 700; margin-bottom: 1rem; }
.tbl { width: 100%; border-collapse: collapse; border-top: 3px double var(--ink); }
.tbl th, .tbl td { text-align: left; padding: .7rem .5rem; border-bottom: 1px solid var(--rule); }
.tbl th { font-family: var(--serif); font-size: .9rem; }
.you { color: var(--pencil); font-size: .85rem; }
.act { text-align: right; }
.forms { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 24px; margin-top: 36px; }
.box { display: flex; flex-direction: column; gap: .9rem; padding: 22px; border: 1.5px solid var(--ink); }
.box h2 { font-size: 1.2rem; }
.box label { display: flex; flex-direction: column; gap: .25rem; font-weight: 700; font-size: .9rem; }
.box input { min-height: 44px; border: 0; border-bottom: 1.5px solid var(--ink); background: transparent; font-weight: 400; font-size: 1rem; }
.box .btn { align-self: flex-start; margin-top: .4rem; }
@media (max-width: 520px) { .tbl th:nth-child(3), .tbl td:nth-child(3) { display: none; } }
</style>
