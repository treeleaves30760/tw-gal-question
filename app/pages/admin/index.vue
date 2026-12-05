<script setup lang="ts">
import { THEME_PRESETS, type ThemePreset } from '#shared/theme'

definePageMeta({ middleware: 'admin' })
useHead({ title: '活動｜Gal同好會後台' })

interface AdminForm {
  id: number, slug: string, title: string, status: 'draft' | 'open' | 'closed', accepting: boolean, closesAt: string | null
  submissions: number, lastSubmissionAt: string | null, groups: { key: string, title: string, count: number }[]
}
interface AdminEvent {
  id: number, slug: string, title: string, summary: string, status: 'draft' | 'live' | 'archived'
  theme: { preset: ThemePreset }, forms: AdminForm[]
}
const { data: events, error } = await useFetch<AdminEvent[]>('/api/admin/events')
const notice = ref('')

const EVENT_STATUS = { draft: '準備中', live: '公開', archived: '已結束' } as const
const FORM_STATUS = { draft: '草稿', open: '收件中', closed: '已關閉' } as const
const formStatus = (f: AdminForm) => (f.status === 'open' && !f.accepting ? '已過截止時間' : FORM_STATUS[f.status])
const ago = (iso: string | null) => {
  if (!iso) return '還沒有回應'
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1) return '剛剛'
  if (m < 60) return `${m} 分鐘前`
  if (m < 60 * 24) return `${Math.round(m / 60)} 小時前`
  return `${Math.round(m / 1440)} 天前`
}

/* 新增活動 */
const creating = ref(false)
const draft = reactive({ title: '', slug: '', preset: 'minimal' as ThemePreset })
const createError = ref('')
async function create() {
  createError.value = ''
  try {
    const res = await $fetch<{ event: { id: number } }>('/api/admin/events', {
      method: 'POST', body: { title: draft.title, slug: draft.slug, theme: { preset: draft.preset } }
    })
    await navigateTo(`/admin/events/${res.event.id}`)
  } catch (err) { createError.value = errorText(err) }
}
</script>

<template>
  <AdminShell>
    <main class="adm-page">
      <div class="adm-head">
        <h1>活動</h1>
        <button type="button" class="btn btn--red" :aria-expanded="creating" @click="creating = !creating">{{ creating ? '取消' : '新增活動' }}</button>
      </div>
      <p class="adm-lede">一個活動底下可以有好幾份表單，例如題目徵集、報名、會後問卷。活動網址是 /活動代號，表單網址是 /活動代號/表單代號。</p>

      <form v-if="creating" class="adm-panel adm-panel--dashed" @submit.prevent="create">
        <div class="adm-grid">
          <label class="adm-label">活動名稱<input v-model="draft.title" class="adm-input" required maxlength="80" placeholder="例：2027 夏季同好會"></label>
          <label class="adm-label">網址代號
            <input v-model="draft.slug" class="adm-input" required pattern="[a-z0-9]([a-z0-9-]*[a-z0-9])?" maxlength="48" placeholder="例：summer-2027" autocapitalize="off" spellcheck="false">
            <small>英文小寫、數字、連字號</small>
          </label>
          <label class="adm-label">風格
            <select v-model="draft.preset" class="adm-input">
              <option v-for="(p, k) in THEME_PRESETS" :key="k" :value="k">{{ p.label }}</option>
            </select>
          </label>
        </div>
        <div class="adm-actions">
          <button class="btn btn--red" type="submit">建立活動</button>
          <span class="adm-muted">建立後是「準備中」，只有主辦看得到，準備好再公開。</span>
        </div>
        <p v-if="createError" class="adm-err" role="alert">{{ createError }}</p>
      </form>

      <p v-if="error" class="adm-err" role="alert">{{ errorText(error, '讀不到活動列表') }}</p>

      <ol class="events">
        <li v-for="e in events" :key="e.id" class="event">
          <div class="event__head">
            <NuxtLink :to="`/admin/events/${e.id}`" class="event__title">{{ e.title }}</NuxtLink>
            <span class="adm-tag" :class="`adm-tag--${e.status}`">{{ EVENT_STATUS[e.status] }}</span>
            <span class="adm-muted">/{{ e.slug }}・{{ THEME_PRESETS[e.theme.preset]?.label }}</span>
            <NuxtLink :to="`/admin/events/${e.id}`" class="btn btn--sm event__open">管理活動</NuxtLink>
          </div>
          <ul v-if="e.forms.length" class="forms">
            <li v-for="f in e.forms" :key="f.id" class="form">
              <div class="form__main">
                <NuxtLink :to="`/admin/forms/${f.id}`" class="form__title">{{ f.title }}</NuxtLink>
                <span class="adm-tag" :class="`adm-tag--${f.accepting ? 'open' : f.status === 'draft' ? 'draft' : 'closed'}`">{{ formStatus(f) }}</span>
                <span class="adm-muted">{{ f.submissions }} 份回應・{{ ago(f.lastSubmissionAt) }}</span>
              </div>
              <div class="form__links">
                <NuxtLink :to="`/admin/forms/${f.id}`">試算表</NuxtLink>
                <NuxtLink :to="`/admin/forms/${f.id}/summary`">統計</NuxtLink>
                <NuxtLink :to="`/admin/forms/${f.id}/edit`">編輯</NuxtLink>
              </div>
            </li>
          </ul>
          <p v-else class="adm-muted event__none">還沒有表單。</p>
        </li>
      </ol>
      <p v-if="events && !events.length" class="adm-muted">還沒有活動，按「新增活動」開始。</p>
      <Transition name="adm-fade"><p v-if="notice" class="adm-notice" role="status" @click="notice = ''">{{ notice }}</p></Transition>
    </main>
  </AdminShell>
</template>

<style scoped>
.events { list-style: none; padding: 0; margin: 28px 0 0; border-top: 3px double var(--ink); }
.event { padding: 22px 0 18px; border-bottom: 1px solid var(--rule); }
.event__head { display: flex; align-items: center; gap: .5rem .8rem; flex-wrap: wrap; }
.event__title { font-family: var(--serif); font-weight: 900; font-size: 1.4rem; text-decoration: none; letter-spacing: .04em; }
.event__title:hover { color: var(--red); }
.event__open { margin-left: auto; }
.event__none { margin-top: .5rem; }
.forms { list-style: none; padding: 0; margin: .8rem 0 0; display: grid; gap: .2rem; }
.form { display: flex; justify-content: space-between; gap: .4rem 1.2rem; flex-wrap: wrap; align-items: center; padding: .45rem .8rem; border-left: 3px solid var(--rule-soft); }
.form:hover { border-left-color: var(--red); background: var(--red-wash); }
.form__main { display: flex; gap: .4rem .8rem; align-items: center; flex-wrap: wrap; min-width: 0; }
.form__title { font-weight: 700; text-decoration: none; }
.form__title:hover { color: var(--red); }
.form__links { display: flex; gap: .2rem; }
.form__links a { padding: .3rem .6rem; min-height: 36px; display: inline-flex; align-items: center; color: var(--pencil); font-size: .9rem; border-radius: 3px; }
.form__links a:hover { color: var(--red); }
</style>
