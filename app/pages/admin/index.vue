<script setup lang="ts">
definePageMeta({ middleware: 'admin' })
useHead({ title: '表單｜題目徵集後台' })

interface FormSummary {
  id: number, slug: string, title: string, kicker: string, status: 'open' | 'closed', isDefault: boolean
  updatedAt: string, submissionCount: number, lastSubmissionAt: string | null
  groups: { key: string, title: string, count: number }[]
}
const { data: forms, refresh, error } = await useFetch<FormSummary[]>('/api/admin/forms')
const notice = ref('')
const origin = ref('')
onMounted(() => { origin.value = location.origin })

const publicUrl = (f: FormSummary) => `${origin.value}${f.isDefault ? '/' : `/f/${f.slug}`}`
async function copyLink(f: FormSummary) {
  try { await navigator.clipboard.writeText(publicUrl(f)); notice.value = `已複製「${f.title}」的投稿連結` } catch { notice.value = publicUrl(f) }
}
async function update(f: FormSummary, body: Record<string, unknown>, done: string) {
  try {
    await $fetch(`/api/admin/forms/${f.id}`, { method: 'PUT', body })
    notice.value = done
    await refresh()
  } catch (err) { notice.value = errorText(err) }
}
const ago = (iso: string | null) => {
  if (!iso) return '還沒有投稿'
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1) return '剛剛'
  if (m < 60) return `${m} 分鐘前`
  if (m < 60 * 24) return `${Math.round(m / 60)} 小時前`
  return `${Math.round(m / 1440)} 天前`
}

/* 新增 */
const creating = ref(false)
const draft = reactive({ title: '', slug: '', from: '' })
const createError = ref('')
async function create() {
  createError.value = ''
  try {
    const res = await $fetch<{ id: number }>('/api/admin/forms', { method: 'POST', body: { ...draft } })
    await navigateTo(`/admin/forms/${res.id}/edit`)
  } catch (err) { createError.value = errorText(err) }
}
</script>

<template>
  <AdminShell>
    <main class="page">
      <div class="page__head">
        <h1>徵集表單</h1>
        <button type="button" class="btn btn--red" @click="creating = !creating">{{ creating ? '取消' : '新增表單' }}</button>
      </div>
      <p class="page__lede">每份表單有自己的投稿網址與試算表。設為「首頁」的那份，會直接出現在網站首頁。</p>

      <form v-if="creating" class="create" @submit.prevent="create">
        <label>表單標題<input v-model="draft.title" required placeholder="例：2027 夏季同好會題目徵集"></label>
        <label>網址代號<input v-model="draft.slug" required pattern="[a-z0-9-]+" placeholder="例：summer-2027" autocapitalize="off" spellcheck="false"></label>
        <label>從哪裡開始
          <select v-model="draft.from">
            <option value="">空白表單</option>
            <option value="huangjuan">黃卷題目徵集範本</option>
            <option v-for="f in forms" :key="f.id" :value="String(f.id)">複製「{{ f.title }}」的欄位</option>
          </select>
        </label>
        <button class="btn btn--red" type="submit">建立並開始編輯</button>
        <p v-if="createError" class="err" role="alert">{{ createError }}</p>
      </form>

      <p v-if="error" class="err" role="alert">{{ errorText(error, '讀不到表單列表') }}</p>

      <ol class="list">
        <li v-for="f in forms" :key="f.id" class="row">
          <div class="row__main">
            <div class="row__title">
              <NuxtLink :to="`/admin/forms/${f.id}`" class="row__link">{{ f.title }}</NuxtLink>
              <span class="tag" :class="f.status === 'open' ? 'tag--open' : 'tag--closed'">{{ f.status === 'open' ? '收件中' : '已關閉' }}</span>
              <span v-if="f.isDefault" class="tag tag--home">首頁</span>
            </div>
            <p class="row__meta">
              <span>/{{ f.isDefault ? '' : `f/${f.slug}` }}</span>
              <span>{{ f.submissionCount }} 份投稿，最新一份 {{ ago(f.lastSubmissionAt) }}</span>
            </p>
            <ul class="row__counts">
              <li v-for="g in f.groups" :key="g.key">{{ g.title }}<b>{{ g.count }}</b></li>
            </ul>
          </div>
          <div class="row__actions">
            <NuxtLink :to="`/admin/forms/${f.id}`" class="btn btn--sm">開啟試算表</NuxtLink>
            <NuxtLink :to="`/admin/forms/${f.id}/edit`" class="btn btn--sm">編輯表單</NuxtLink>
            <button type="button" class="btn btn--ghost btn--sm" @click="copyLink(f)">複製投稿連結</button>
            <button
              type="button"
              class="btn btn--ghost btn--sm"
              @click="update(f, { status: f.status === 'open' ? 'closed' : 'open' }, f.status === 'open' ? `已關閉「${f.title}」` : `「${f.title}」開始收件`)"
            >
              {{ f.status === 'open' ? '關閉收件' : '開始收件' }}
            </button>
            <button v-if="!f.isDefault" type="button" class="btn btn--ghost btn--sm" @click="update(f, { isDefault: true }, `首頁改成「${f.title}」`)">設為首頁</button>
          </div>
        </li>
      </ol>
      <p class="sr-only" role="status">{{ notice }}</p>
      <Transition name="fade"><p v-if="notice" class="notice" @click="notice = ''">{{ notice }}</p></Transition>
    </main>
  </AdminShell>
</template>

<style scoped>
.page { max-width: 1040px; margin: 0 auto; padding: 36px clamp(16px, 3vw, 32px) 80px; }
.page__head { display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
h1 { font-size: 2rem; letter-spacing: .08em; }
.page__lede { color: var(--pencil); margin-top: .4rem; max-width: 60ch; }
.create { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px 20px; align-items: end; margin-top: 24px; padding: 20px; border: 1.5px dashed var(--ink); }
.create label { display: flex; flex-direction: column; gap: .3rem; font-weight: 700; font-size: .9rem; }
.create input, .create select { min-height: 44px; border: 0; border-bottom: 1.5px solid var(--ink); background: transparent; font-weight: 400; font-size: 1rem; }
.err { color: var(--red); font-weight: 700; margin-top: 1rem; }
.list { list-style: none; padding: 0; margin: 28px 0 0; border-top: 3px double var(--ink); }
.row { display: flex; gap: 1.2rem 2rem; justify-content: space-between; flex-wrap: wrap; padding: 22px 0; border-bottom: 1px solid var(--rule); }
.row__main { min-width: 0; flex: 1 1 360px; }
.row__title { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; }
.row__link { font-family: var(--serif); font-weight: 900; font-size: 1.3rem; text-decoration: none; }
.row__link:hover { color: var(--red); }
.row__meta { display: flex; gap: .3rem 1.2rem; flex-wrap: wrap; color: var(--pencil); font-size: .88rem; margin-top: .2rem; }
.row__counts { list-style: none; padding: 0; margin: .6rem 0 0; display: flex; gap: .3rem 1.4rem; flex-wrap: wrap; font-size: .92rem; }
.row__counts b { color: var(--red); font-family: var(--serif); margin-left: .35em; font-size: 1.1em; }
.row__actions { display: flex; gap: .4rem; flex-wrap: wrap; align-items: flex-start; align-content: flex-start; max-width: 460px; }
.tag { font-size: .76rem; font-weight: 700; padding: .05rem .5rem; border: 1.5px solid currentColor; border-radius: 3px; }
.tag--open { color: var(--ok); }
.tag--closed { color: var(--pencil); }
.tag--home { color: var(--red); }
.notice { position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%); background: var(--ink); color: var(--paper); padding: .6rem 1.1rem; border-radius: 4px; max-width: calc(100vw - 32px); cursor: pointer; }
.fade-enter-active, .fade-leave-active { transition: opacity .2s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
</style>
