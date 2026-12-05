<script setup lang="ts">
import type { MetaPair } from '#shared/schema'
import type { ThemeSpec } from '#shared/theme'

interface EventPage {
  slug: string
  title: string
  summary: string
  meta: MetaPair[]
  theme: ThemeSpec
  status: 'draft' | 'live' | 'archived'
  preview: boolean
  forms: { slug: string, title: string, kicker: string, intro: string, accepting: boolean, draft: boolean, closesAt: string | null }[]
}

const route = useRoute()
const path = computed(() => `/api/p/${String(route.params.event)}`)
const { data: ev, error } = await useFetch<EventPage>(path, { key: path.value })
useHead(() => ({ title: ev.value ? `${ev.value.title}｜Gal同好會` : 'Gal同好會' }))
useThemeHead(() => ev.value?.theme, () => `event-${ev.value?.slug ?? ''}`)

const deadline = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} 截止`
}
const open = computed(() => ev.value?.forms.filter(f => f.accepting) ?? [])
const closed = computed(() => ev.value?.forms.filter(f => !f.accepting) ?? [])
</script>

<template>
  <div
    v-if="ev"
    class="gq-theme"
    :data-preset="ev.theme.preset"
    :data-scheme="ev.theme.scheme && ev.theme.scheme !== 'auto' ? ev.theme.scheme : undefined"
    :data-gq="`event-${ev.slug}`"
  >
    <p v-if="ev.preview" class="gq-banner" role="status">預覽：活動還沒公開，只有登入的主辦看得到。</p>
    <main class="ev gq-form paper-grain">
      <figure v-if="ev.theme.cover" class="ev__cover">
        <img :src="`/api/assets/${ev.theme.cover}`" :alt="ev.theme.coverAlt ?? ''" fetchpriority="high">
      </figure>
      <header class="ev__head gq-head">
        <NuxtLink to="/" class="ev__home">Gal同好會</NuxtLink>
        <h1 class="ev__title">{{ ev.title }}</h1>
        <p v-if="ev.status === 'archived'" class="ev__archived">這個活動已經結束，表單只保留紀錄。</p>
        <p v-if="ev.summary" class="ev__summary">{{ ev.summary }}</p>
        <dl v-if="ev.meta.length" class="ev__meta">
          <div v-for="m in ev.meta" :key="m.label"><dt>{{ m.label }}</dt><dd>{{ m.value }}</dd></div>
        </dl>
      </header>

      <section v-if="open.length" class="ev__list" aria-labelledby="ev-open">
        <h2 id="ev-open" class="ev__h gq-section-title">正在收件</h2>
        <ul class="forms">
          <li v-for="f in open" :key="f.slug">
            <NuxtLink :to="`/${ev.slug}/${f.slug}`" class="form-link">
              <span class="form-link__body">
                <span v-if="f.kicker" class="form-link__kicker">{{ f.kicker }}</span>
                <span class="form-link__title">{{ f.title }}</span>
                <span v-if="f.intro" class="form-link__intro">{{ f.intro }}</span>
              </span>
              <span class="form-link__side">
                <span v-if="f.draft" class="tag">草稿</span>
                <span v-if="f.closesAt" class="form-link__when">{{ deadline(f.closesAt) }}</span>
                <span class="form-link__go" aria-hidden="true">填寫</span>
              </span>
            </NuxtLink>
          </li>
        </ul>
      </section>
      <p v-else class="ev__empty">目前沒有正在收件的表單。</p>

      <section v-if="closed.length" class="ev__list ev__list--closed" aria-labelledby="ev-closed">
        <h2 id="ev-closed" class="ev__h ev__h--sm">已截止</h2>
        <ul class="forms">
          <li v-for="f in closed" :key="f.slug">
            <NuxtLink :to="`/${ev.slug}/${f.slug}`" class="form-link form-link--closed">
              <span class="form-link__body"><span class="form-link__title">{{ f.title }}</span></span>
              <span class="form-link__side"><span v-if="f.draft" class="tag">草稿</span><span class="form-link__when">已截止</span></span>
            </NuxtLink>
          </li>
        </ul>
      </section>
      <footer class="ev__foot">
        <NuxtLink to="/">所有活動</NuxtLink>
        <NuxtLink to="/admin">主辦登入</NuxtLink>
      </footer>
    </main>
  </div>
  <NotFound v-else :message="error?.statusCode === 404 ? '找不到這個活動，網址可能打錯了。' : '暫時讀不到活動，請稍後重新整理。'" />
</template>

<style scoped>
.gq-theme { padding: clamp(0px, 3vw, 40px) clamp(0px, 3vw, 32px) 64px; }
.gq-theme:has(.gq-banner) { padding-top: 0; }
.gq-banner + .ev { margin-top: clamp(0px, 3vw, 40px); }
.ev {
  --pad: clamp(20px, 6vw, 64px);
  max-width: 820px; margin: 0 auto; padding: clamp(28px, 6vw, 64px) var(--pad) 28px;
  background-color: var(--paper); box-shadow: var(--shadow);
}
.ev__cover { margin: calc(-1 * clamp(28px, 6vw, 64px)) calc(-1 * var(--pad)) 28px; }
.ev__cover img { display: block; width: 100%; max-height: 380px; object-fit: cover; }
.ev__home { display: inline-flex; min-height: 44px; align-items: center; color: var(--pencil); font-size: .9rem; text-decoration: none; letter-spacing: .08em; }
.ev__home:hover { color: var(--red); }
.ev__title { font-size: clamp(2rem, 7vw, 3.4rem); line-height: 1.15; letter-spacing: .04em; margin-top: .3rem; overflow-wrap: anywhere; }
.ev__archived { margin-top: .8rem; color: var(--red); font-weight: 700; }
.ev__summary { margin-top: 1rem; color: var(--pencil); max-width: 60ch; white-space: pre-line; line-height: 1.9; }
.ev__meta { display: flex; flex-wrap: wrap; gap: .4rem 2rem; margin: 1.2rem 0 0; }
.ev__meta div { display: flex; gap: .6rem; }
.ev__meta dt { color: var(--pencil); }
.ev__meta dd { margin: 0; font-weight: 700; }
.ev__list { margin-top: 44px; }
.ev__h { font-size: 1.35rem; letter-spacing: .08em; padding-bottom: .6rem; border-bottom: 2px solid var(--ink); }
.ev__h--sm { font-size: 1.05rem; border-bottom-width: 1px; color: var(--pencil); }
.ev__empty { margin-top: 40px; color: var(--pencil); }
.forms { list-style: none; margin: 0; padding: 0; }
.forms li { border-bottom: 1px solid var(--rule); }
.form-link {
  display: flex; gap: 1.2rem; align-items: center; justify-content: space-between;
  padding: 1.2rem .2rem; text-decoration: none; color: inherit; min-height: 64px;
  transition: background .15s, padding .2s var(--ease);
}
.form-link:hover { background: var(--red-wash); padding-inline: .8rem; }
.form-link__body { display: flex; flex-direction: column; min-width: 0; gap: .15rem; }
.form-link__kicker { font-size: .82rem; color: var(--pencil); letter-spacing: .06em; }
.form-link__title { font-family: var(--serif); font-weight: 900; font-size: 1.3rem; letter-spacing: .04em; }
.form-link__intro { color: var(--pencil); font-size: .92rem; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.form-link__side { display: flex; align-items: center; gap: .8rem; flex: none; }
.form-link__when { font-size: .82rem; color: var(--pencil); white-space: nowrap; }
.form-link__go { padding: .35rem 1rem; border-radius: var(--radius, 3px); background: var(--red); color: var(--on-red); font-weight: 700; white-space: nowrap; }
.form-link--closed .form-link__title { font-size: 1.05rem; font-weight: 700; color: var(--pencil); }
.tag { font-size: .75rem; padding: 0 .5em; border: 1px solid var(--pencil); border-radius: 3px; color: var(--pencil); }
@media (max-width: 560px) {
  .form-link { flex-direction: column; align-items: stretch; }
  .form-link__side { justify-content: space-between; }
}
.ev__foot { display: flex; justify-content: space-between; margin-top: 48px; font-size: .85rem; }
.ev__foot a { color: var(--pencil); min-height: 44px; display: inline-flex; align-items: center; }
</style>
