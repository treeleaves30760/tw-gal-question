<script setup lang="ts">
definePageMeta({ middleware: 'admin' })
useHead({ title: 'API｜Gal同好會後台' })

interface TokenRow {
  id: number, name: string, hint: string, scope: 'read' | 'write', eventId: number | null, eventTitle: string | null
  createdAt: string, lastUsedAt: string | null, expiresAt: string | null, revokedAt: string | null, createdBy: string | null
}
const { data: tokens, refresh } = await useFetch<TokenRow[]>('/api/admin/tokens')
const { data: events } = await useFetch<{ id: number, title: string }[]>('/api/admin/events')
const origin = ref('')
onMounted(() => { origin.value = location.origin })

const draft = reactive({ name: '', scope: 'write' as 'read' | 'write', eventId: '', expiresDays: '90' })
const created = ref<{ token: string, name: string } | null>(null)
const createError = ref('')
const notice = ref('')
async function create() {
  createError.value = ''
  try {
    const res = await $fetch<{ token: string }>('/api/admin/tokens', {
      method: 'POST',
      body: { name: draft.name, scope: draft.scope, eventId: draft.eventId || null, expiresDays: draft.expiresDays ? Number(draft.expiresDays) : null }
    })
    created.value = { token: res.token, name: draft.name }
    draft.name = ''
    await refresh()
  } catch (err) { createError.value = errorText(err) }
}
async function revoke(t: TokenRow) {
  try {
    await $fetch(`/api/admin/tokens/${t.id}`, { method: 'DELETE' })
    notice.value = `已撤銷「${t.name}」`
    await refresh()
  } catch (err) { notice.value = errorText(err) }
}
async function copy(text: string, done: string) {
  try { await navigator.clipboard.writeText(text); notice.value = done } catch { notice.value = '請手動選取複製' }
}
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('zh-TW', { dateStyle: 'medium', timeStyle: 'short' }) : '—')
const envBlock = computed(() => created.value ? `export GQ_URL=${origin.value}\nexport GQ_TOKEN=${created.value.token}` : '')
</script>

<template>
  <AdminShell>
    <main class="adm-page">
      <div class="adm-head"><h1>API 與 AI 助手</h1></div>
      <p class="adm-lede">
        建立 token 之後，Claude 之類的 AI 助手就能透過 API 幫你建立活動、設計表單、讀回應與統計。
        專案裡的 <span class="adm-code">skills/gal-question-forms</span> 是給 Claude 的使用說明，<span class="adm-code">scripts/gq.mjs</span> 是它用的指令工具。
      </p>

      <section v-if="created" class="adm-panel made" aria-labelledby="tk-made">
        <h2 id="tk-made">「{{ created.name }}」的 token</h2>
        <p>只會顯示這一次，關掉就看不到了。把下面兩行貼到要用的那台電腦的終端機（或 shell 設定檔）：</p>
        <pre class="env">{{ envBlock }}</pre>
        <div class="adm-actions">
          <button type="button" class="btn btn--red btn--sm" @click="copy(envBlock, '已複製，記得貼到安全的地方')">複製</button>
          <button type="button" class="btn btn--ghost btn--sm" @click="created = null">我存好了</button>
        </div>
        <p class="adm-muted">token 等於你的後台權限，不要貼到公開的地方或 git 裡。外流了就到下面撤銷。</p>
      </section>

      <form class="adm-panel adm-panel--dashed" aria-labelledby="tk-new" @submit.prevent="create">
        <h2 id="tk-new">建立 token</h2>
        <div class="adm-grid">
          <label class="adm-label">名稱<input v-model="draft.name" class="adm-input" required maxlength="40" placeholder="例：Claude（我的筆電）"></label>
          <label class="adm-label">權限
            <select v-model="draft.scope" class="adm-input">
              <option value="write">讀寫：可以建立與修改活動、表單、審稿狀態</option>
              <option value="read">唯讀：只能看表單、回應與統計</option>
            </select>
          </label>
          <label class="adm-label">範圍
            <select v-model="draft.eventId" class="adm-input">
              <option value="">所有活動</option>
              <option v-for="e in events" :key="e.id" :value="String(e.id)">只限：{{ e.title }}</option>
            </select>
          </label>
          <label class="adm-label">有效期限
            <select v-model="draft.expiresDays" class="adm-input">
              <option value="7">7 天</option>
              <option value="30">30 天</option>
              <option value="90">90 天</option>
              <option value="365">一年</option>
              <option value="">不過期</option>
            </select>
          </label>
        </div>
        <div class="adm-actions"><button class="btn btn--red" type="submit">建立</button></div>
        <p v-if="createError" class="adm-err" role="alert">{{ createError }}</p>
      </form>

      <section class="list" aria-labelledby="tk-list">
        <h2 id="tk-list" class="list__h">已建立的 token</h2>
        <div class="table-wrap">
          <table v-if="tokens?.length" class="tbl">
            <thead><tr><th>名稱</th><th>權限</th><th>範圍</th><th>最後使用</th><th>到期</th><th><span class="sr-only">操作</span></th></tr></thead>
            <tbody>
              <tr v-for="t in tokens" :key="t.id" :class="{ off: t.revokedAt }">
                <td><b>{{ t.name }}</b><br><span class="adm-muted">…{{ t.hint }}・{{ t.createdBy ?? '' }}建立</span></td>
                <td>{{ t.scope === 'write' ? '讀寫' : '唯讀' }}</td>
                <td>{{ t.eventTitle ?? '所有活動' }}</td>
                <td>{{ fmt(t.lastUsedAt) }}</td>
                <td>{{ t.revokedAt ? '已撤銷' : t.expiresAt ? fmt(t.expiresAt) : '不過期' }}</td>
                <td><button v-if="!t.revokedAt" type="button" class="btn btn--ghost btn--sm" @click="revoke(t)">撤銷</button></td>
              </tr>
            </tbody>
          </table>
          <p v-else class="adm-muted">還沒有 token。</p>
        </div>
      </section>
      <Transition name="adm-fade"><p v-if="notice" class="adm-notice" role="status" @click="notice = ''">{{ notice }}</p></Transition>
    </main>
  </AdminShell>
</template>

<style scoped>
.made { border-color: var(--red); }
.env { margin: .8rem 0 0; padding: .8rem 1rem; background: var(--ink); color: var(--paper); font-family: ui-monospace, 'SF Mono', Menlo, monospace; font-size: .85rem; overflow-x: auto; white-space: pre; border-radius: 3px; }
.list { margin-top: 32px; }
.list__h { font-size: 1.15rem; letter-spacing: .08em; margin-bottom: 10px; }
.table-wrap { overflow-x: auto; }
.tbl { width: 100%; border-collapse: collapse; font-size: .92rem; }
.tbl th { text-align: left; font-size: .82rem; color: var(--pencil); font-weight: 700; padding: .4rem .6rem; border-bottom: 1.5px solid var(--ink); white-space: nowrap; }
.tbl td { padding: .6rem; border-bottom: 1px solid var(--rule); vertical-align: top; }
.tbl tr.off { opacity: .5; }
</style>
