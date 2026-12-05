<script setup lang="ts">
import type { MetaPair } from '#shared/schema'
import type { Issue, ThemeSpec } from '#shared/theme'
import { FORM_TEMPLATES } from '#shared/presets'

definePageMeta({ middleware: 'admin' })

interface AdminForm {
  id: number, slug: string, title: string, status: 'draft' | 'open' | 'closed', accepting: boolean, closesAt: string | null
  submissions: number, lastSubmissionAt: string | null, groups: { key: string, title: string, count: number }[]
}
interface AdminEvent {
  id: number, slug: string, title: string, summary: string, meta: MetaPair[], status: 'draft' | 'live' | 'archived'
  theme: ThemeSpec, forms: AdminForm[]
}

const route = useRoute()
const id = computed(() => Number(route.params.id))
const { data: ev, error, refresh } = await useFetch<AdminEvent>(() => `/api/admin/events/${id.value}`)
useHead(() => ({ title: `${ev.value?.title ?? '活動'}｜Gal同好會後台` }))

const notice = ref('')
const origin = ref('')
onMounted(() => { origin.value = location.origin })

/* ───────── 活動設定 ───────── */
const edit = reactive({ title: '', slug: '', summary: '', meta: [] as MetaPair[], theme: { preset: 'minimal' } as ThemeSpec })
watch(ev, (v) => {
  if (!v) return
  Object.assign(edit, { title: v.title, slug: v.slug, summary: v.summary, meta: v.meta.map(m => ({ ...m })), theme: { ...v.theme } })
}, { immediate: true })
const dirty = computed(() => ev.value && JSON.stringify({ t: edit.title, s: edit.slug, m: edit.summary, x: edit.meta, th: edit.theme })
  !== JSON.stringify({ t: ev.value.title, s: ev.value.slug, m: ev.value.summary, x: ev.value.meta, th: ev.value.theme }))
const saving = ref(false)
const saveError = ref('')
const warnings = ref<Issue[]>([])
async function save(extra: Record<string, unknown> = {}, done = '已儲存') {
  saving.value = true
  saveError.value = ''
  try {
    const res = await $fetch<{ warnings: Issue[] }>(`/api/admin/events/${id.value}`, {
      method: 'PATCH',
      body: { title: edit.title, slug: edit.slug, summary: edit.summary, meta: edit.meta.filter(m => m.label.trim() && m.value.trim()), theme: edit.theme, ...extra }
    })
    warnings.value = res.warnings
    notice.value = done
    await refresh()
  } catch (err) { saveError.value = errorText(err) } finally { saving.value = false }
}
const STATUS = {
  draft: { label: '準備中', hint: '只有登入的主辦看得到活動頁與表單。' },
  live: { label: '公開', hint: '活動頁出現在網站首頁，收件中的表單任何人都能填。' },
  archived: { label: '已結束', hint: '活動頁還看得到，但所有表單都停止收件。' }
} as const

/* ───────── 表單 ───────── */
const FORM_STATUS = { draft: '草稿', open: '收件中', closed: '已關閉' } as const
const formUrl = (f: AdminForm) => `${origin.value}/${ev.value?.slug}/${f.slug}`
async function copy(text: string, done: string) {
  try { await navigator.clipboard.writeText(text); notice.value = done } catch { notice.value = text }
}
async function setForm(f: AdminForm, body: Record<string, unknown>, done: string) {
  try {
    await $fetch(`/api/admin/forms/${f.id}`, { method: 'PUT', body })
    notice.value = done
    await refresh()
  } catch (err) { notice.value = errorText(err) }
}
async function move(f: AdminForm, dir: -1 | 1) {
  const list = ev.value!.forms
  const i = list.findIndex(x => x.id === f.id)
  const j = i + dir
  if (j < 0 || j >= list.length) return
  const order = [...list]
  ;[order[i], order[j]] = [order[j]!, order[i]!]
  await Promise.all(order.map((x, pos) => $fetch(`/api/admin/forms/${x.id}`, { method: 'PUT', body: { position: pos } })))
  await refresh()
}

const creating = ref(false)
const draft = reactive({ title: '', slug: '', from: 'blank' })
const createError = ref('')
async function createForm() {
  createError.value = ''
  const body: Record<string, unknown> = { slug: draft.slug, title: draft.title }
  if (draft.from.startsWith('copy:')) body.copyFrom = Number(draft.from.slice(5))
  else body.template = draft.from
  try {
    const res = await $fetch<{ id: number }>(`/api/admin/events/${id.value}/forms`, { method: 'POST', body })
    await navigateTo(`/admin/forms/${res.id}/edit`)
  } catch (err) { createError.value = errorText(err) }
}
const { data: allEvents } = await useFetch<{ id: number, title: string, forms: { id: number, title: string }[] }[]>('/api/admin/events')

/* ───────── 刪除 ───────── */
const confirmSlug = ref('')
async function destroy() {
  try {
    await $fetch(`/api/admin/events/${id.value}`, { method: 'DELETE', body: { confirm: confirmSlug.value } })
    await navigateTo('/admin')
  } catch (err) { notice.value = errorText(err) }
}
</script>

<template>
  <AdminShell>
    <main v-if="ev" class="adm-page">
      <nav class="adm-crumbs" aria-label="位置"><NuxtLink to="/admin">活動</NuxtLink><span aria-hidden="true">／</span><span>{{ ev.title }}</span></nav>
      <div class="adm-head">
        <h1>{{ ev.title }}</h1>
        <div class="head-actions">
          <a :href="`/${ev.slug}`" target="_blank" rel="noopener" class="btn btn--sm">打開活動頁</a>
          <button type="button" class="btn btn--ghost btn--sm" @click="copy(`${origin}/${ev.slug}`, '已複製活動連結')">複製活動連結</button>
        </div>
      </div>

      <!-- 狀態 -->
      <section class="status" aria-labelledby="ev-status">
        <h2 id="ev-status" class="sr-only">活動狀態</h2>
        <div class="status__seg" role="radiogroup" aria-label="活動狀態">
          <button
            v-for="(s, k) in STATUS"
            :key="k"
            type="button"
            role="radio"
            :aria-checked="ev.status === k"
            class="status__opt"
            :class="{ 'status__opt--on': ev.status === k }"
            @click="ev.status !== k && save({ status: k }, `活動改為「${s.label}」`)"
          >
            {{ s.label }}
          </button>
        </div>
        <p class="adm-muted">{{ STATUS[ev.status].hint }}</p>
      </section>

      <!-- 表單 -->
      <section class="adm-panel" aria-labelledby="ev-forms">
        <div class="adm-head">
          <h2 id="ev-forms">表單</h2>
          <button type="button" class="btn btn--red btn--sm" :aria-expanded="creating" @click="creating = !creating">{{ creating ? '取消' : '新增表單' }}</button>
        </div>
        <form v-if="creating" class="newform" @submit.prevent="createForm">
          <div class="adm-grid">
            <label class="adm-label">表單標題<input v-model="draft.title" class="adm-input" required maxlength="120" placeholder="例：會後問卷"></label>
            <label class="adm-label">網址代號
              <input v-model="draft.slug" class="adm-input" required pattern="[a-z0-9]([a-z0-9-]*[a-z0-9])?" maxlength="48" placeholder="例：feedback" autocapitalize="off" spellcheck="false">
              <small>網址會是 /{{ ev.slug }}/{{ draft.slug || '…' }}</small>
            </label>
            <label class="adm-label">從哪裡開始
              <select v-model="draft.from" class="adm-input">
                <option v-for="(t, k) in FORM_TEMPLATES" :key="k" :value="k">範本：{{ t.label }}</option>
                <template v-for="e in allEvents" :key="e.id">
                  <option v-for="f in e.forms" :key="f.id" :value="`copy:${f.id}`">複製：{{ e.title }}／{{ f.title }}</option>
                </template>
              </select>
            </label>
          </div>
          <div class="adm-actions"><button class="btn btn--red" type="submit">建立並開始編輯</button><span class="adm-muted">新表單是草稿，編好再開始收件。</span></div>
          <p v-if="createError" class="adm-err" role="alert">{{ createError }}</p>
        </form>

        <ol v-if="ev.forms.length" class="flist">
          <li v-for="(f, i) in ev.forms" :key="f.id" class="frow">
            <div class="frow__order">
              <button type="button" class="btn btn--ghost btn--sm" :disabled="i === 0" :aria-label="`把「${f.title}」往上移`" @click="move(f, -1)">↑</button>
              <button type="button" class="btn btn--ghost btn--sm" :disabled="i === ev.forms.length - 1" :aria-label="`把「${f.title}」往下移`" @click="move(f, 1)">↓</button>
            </div>
            <div class="frow__main">
              <div class="frow__title">
                <NuxtLink :to="`/admin/forms/${f.id}`">{{ f.title }}</NuxtLink>
                <span class="adm-tag" :class="`adm-tag--${f.accepting ? 'open' : f.status === 'draft' ? 'draft' : 'closed'}`">{{ f.status === 'open' && !f.accepting ? '已過截止時間' : FORM_STATUS[f.status] }}</span>
              </div>
              <p class="adm-muted">/{{ ev.slug }}/{{ f.slug }}・{{ f.submissions }} 份回應<template v-for="g in f.groups" :key="g.key">・{{ g.title }} {{ g.count }}</template></p>
            </div>
            <div class="frow__actions">
              <NuxtLink :to="`/admin/forms/${f.id}`" class="btn btn--sm">試算表</NuxtLink>
              <NuxtLink :to="`/admin/forms/${f.id}/summary`" class="btn btn--sm">統計</NuxtLink>
              <NuxtLink :to="`/admin/forms/${f.id}/edit`" class="btn btn--sm">編輯</NuxtLink>
              <button type="button" class="btn btn--ghost btn--sm" @click="copy(formUrl(f), `已複製「${f.title}」的連結`)">複製連結</button>
              <button v-if="f.status !== 'open'" type="button" class="btn btn--ghost btn--sm" @click="setForm(f, { status: 'open' }, `「${f.title}」開始收件`)">開始收件</button>
              <button v-else type="button" class="btn btn--ghost btn--sm" @click="setForm(f, { status: 'closed' }, `已關閉「${f.title}」`)">關閉收件</button>
            </div>
          </li>
        </ol>
        <p v-else class="adm-muted">還沒有表單，按「新增表單」從範本開始。</p>
      </section>

      <!-- 設定 -->
      <form class="adm-panel" aria-labelledby="ev-settings" @submit.prevent="save()">
        <h2 id="ev-settings">活動頁</h2>
        <div class="adm-grid adm-grid--2">
          <label class="adm-label">活動名稱<input v-model="edit.title" class="adm-input" required maxlength="80"></label>
          <label class="adm-label">網址代號
            <input v-model="edit.slug" class="adm-input" required pattern="[a-z0-9]([a-z0-9-]*[a-z0-9])?" maxlength="48" autocapitalize="off" spellcheck="false">
            <small>改代號後舊連結會失效</small>
          </label>
        </div>
        <label class="adm-label summary">活動說明<textarea v-model="edit.summary" class="adm-input" maxlength="2000" rows="3" placeholder="會出現在活動頁標題下方" /></label>
        <fieldset class="meta">
          <legend class="adm-label">資訊列<small>例：日期、地點、截止日</small></legend>
          <div v-for="(m, i) in edit.meta" :key="i" class="meta__row">
            <input v-model="m.label" class="adm-input" maxlength="20" placeholder="項目" :aria-label="`第 ${i + 1} 列項目`">
            <input v-model="m.value" class="adm-input" maxlength="120" placeholder="內容" :aria-label="`第 ${i + 1} 列內容`">
            <button type="button" class="btn btn--ghost btn--sm" :aria-label="`刪除第 ${i + 1} 列`" @click="edit.meta.splice(i, 1)">刪除</button>
          </div>
          <button v-if="edit.meta.length < 8" type="button" class="btn btn--ghost btn--sm" @click="edit.meta.push({ label: '', value: '' })">＋ 加一列</button>
        </fieldset>

        <h3 class="sub">外觀</h3>
        <p class="adm-muted">旗下的表單預設都用這個外觀，單一表單也可以在編輯器裡另外設定。</p>
        <ThemePanel v-model="edit.theme" :event-id="ev.id" id-base="ev" />

        <ul v-if="warnings.length" class="adm-warn"><li v-for="w in warnings" :key="w.path + w.message">{{ w.message }}</li></ul>
        <p v-if="saveError" class="adm-err" role="alert">{{ saveError }}</p>
        <div class="adm-actions">
          <button type="submit" class="btn btn--red" :disabled="saving || !dirty">{{ saving ? '儲存中…' : dirty ? '儲存活動頁' : '已儲存' }}</button>
        </div>
      </form>

      <section class="adm-panel adm-panel--dashed danger" aria-labelledby="ev-danger">
        <h2 id="ev-danger">刪除活動</h2>
        <p class="adm-muted">活動底下的所有表單、回應、試算表與上傳的檔案都會一起刪除，不能復原。要停止收件請改成「已結束」。</p>
        <div class="adm-actions danger__row">
          <label class="adm-label">
            <span>輸入 <code class="adm-code">{{ ev.slug }}</code> 確認</span>
            <input v-model="confirmSlug" class="adm-input" autocapitalize="off" spellcheck="false">
          </label>
          <button type="button" class="btn btn--sm" :disabled="confirmSlug !== ev.slug" @click="destroy">永久刪除</button>
        </div>
      </section>

      <Transition name="adm-fade"><p v-if="notice" class="adm-notice" role="status" @click="notice = ''">{{ notice }}</p></Transition>
    </main>
    <main v-else class="adm-page"><p class="adm-err">{{ errorText(error, '找不到這個活動') }}</p></main>
  </AdminShell>
</template>

<style scoped>
.head-actions { display: flex; gap: .4rem; flex-wrap: wrap; }
.status { margin-top: 20px; display: flex; align-items: center; gap: .6rem 1.2rem; flex-wrap: wrap; }
.status__seg { display: inline-flex; border: 1.5px solid var(--ink); border-radius: 4px; overflow: hidden; }
.status__opt { min-height: 42px; padding: 0 1.1rem; border: 0; background: transparent; font-weight: 700; cursor: pointer; }
.status__opt + .status__opt { border-left: 1.5px solid var(--ink); }
.status__opt--on { background: var(--ink); color: var(--paper); }
.status__opt:not(.status__opt--on):hover { background: var(--red-wash); }
.newform { margin: 6px 0 18px; padding: 16px; border: 1.5px dashed var(--rule); }
.flist { list-style: none; padding: 0; margin: 10px 0 0; }
.frow { display: flex; gap: .6rem 1rem; align-items: center; flex-wrap: wrap; padding: 12px 0; border-top: 1px solid var(--rule); }
.frow__order { display: flex; flex-direction: column; }
.frow__order .btn { min-height: 28px; padding: 0 .5rem; }
.frow__main { flex: 1 1 260px; min-width: 0; }
.frow__title { display: flex; gap: .6rem; align-items: center; flex-wrap: wrap; }
.frow__title a { font-weight: 900; font-family: var(--serif); font-size: 1.12rem; text-decoration: none; }
.frow__title a:hover { color: var(--red); }
.frow__actions { display: flex; gap: .3rem; flex-wrap: wrap; }
.summary { margin-top: 14px; }
.meta { border: 0; padding: 0; margin: 16px 0 0; display: grid; gap: .4rem; }
.meta__row { display: grid; grid-template-columns: 8rem 1fr auto; gap: .6rem; align-items: center; }
.sub { font-size: 1.05rem; margin-top: 26px; letter-spacing: .06em; }
.sub + .adm-muted { margin: .2rem 0 12px; }
.danger { border-color: var(--red); }
</style>
