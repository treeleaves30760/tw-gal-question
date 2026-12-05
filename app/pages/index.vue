<script setup lang="ts">
interface HomeEvent {
  slug: string
  title: string
  summary: string
  status: 'live' | 'archived'
  forms: { slug: string, title: string, accepting: boolean, closesAt: string | null }[]
}
const { data, error } = await useFetch<{ events: HomeEvent[] }>('/api/home', { key: 'home' })
useHead({ title: 'Gal同好會｜徵集與問卷' })

const live = computed(() => data.value?.events.filter(e => e.status === 'live') ?? [])
const past = computed(() => data.value?.events.filter(e => e.status === 'archived') ?? [])
const openCount = (e: HomeEvent) => e.forms.filter(f => f.accepting).length
</script>

<template>
  <main class="home paper-grain">
    <header class="home__head">
      <h1 class="home__title">Gal同好會</h1>
      <p class="home__lede">同好會的題目徵集、活動報名與問卷都在這裡。不用登入，打開就能填。</p>
    </header>

    <p v-if="error" class="home__empty">暫時讀不到活動列表，請稍後重新整理。</p>

    <section v-else aria-labelledby="home-live">
      <h2 id="home-live" class="home__h">進行中</h2>
      <ol v-if="live.length" class="board">
        <li v-for="e in live" :key="e.slug" class="board__item">
          <NuxtLink :to="`/${e.slug}`" class="board__link">
            <span class="board__title">{{ e.title }}</span>
            <span v-if="e.summary" class="board__summary">{{ e.summary }}</span>
            <span class="board__forms">
              <span v-for="f in e.forms.filter(f => f.accepting).slice(0, 4)" :key="f.slug" class="board__form">{{ f.title }}</span>
            </span>
          </NuxtLink>
          <span class="board__stamp" :class="{ 'board__stamp--off': !openCount(e) }" aria-hidden="true">
            {{ openCount(e) ? '收件中' : '暫停' }}
          </span>
          <span class="sr-only">{{ openCount(e) ? `${openCount(e)} 份表單收件中` : '目前沒有收件中的表單' }}</span>
        </li>
      </ol>
      <p v-else class="home__empty">目前沒有進行中的活動。下次活動開跑時會出現在這裡。</p>
    </section>

    <section v-if="past.length" aria-labelledby="home-past" class="home__past">
      <h2 id="home-past" class="home__h home__h--sm">已結束</h2>
      <ul class="past">
        <li v-for="e in past" :key="e.slug"><NuxtLink :to="`/${e.slug}`">{{ e.title }}</NuxtLink></li>
      </ul>
    </section>

    <footer class="home__foot">
      <NuxtLink to="/admin">主辦登入</NuxtLink>
    </footer>
  </main>
</template>

<style scoped>
.home {
  max-width: 860px; margin: clamp(0px, 4vw, 48px) auto 64px;
  padding: clamp(32px, 7vw, 80px) clamp(20px, 7vw, 80px) 28px;
  box-shadow: var(--shadow);
}
.home__head { padding-bottom: 32px; border-bottom: 3px double var(--ink); }
.home__title {
  font-size: clamp(3rem, 13vw, 6.4rem); line-height: 1; letter-spacing: .06em; font-weight: 900;
  animation: ink-in .9s var(--ease) both;
}
@keyframes ink-in { from { opacity: 0; filter: blur(3px); } to { opacity: 1; filter: blur(0); } }
.home__lede { margin-top: 1.1rem; max-width: 34em; color: var(--pencil); font-size: 1.05rem; }
.home__h { margin-top: 40px; font-size: 1.2rem; letter-spacing: .3em; }
.home__h--sm { font-size: 1rem; color: var(--pencil); }
.home__empty { margin-top: 1rem; color: var(--pencil); }

.board { list-style: none; margin: 14px 0 0; padding: 0; }
.board__item { position: relative; border-bottom: 1px solid var(--rule); }
.board__link {
  display: flex; flex-direction: column; gap: .35rem; padding: 1.4rem 7.5rem 1.4rem 0;
  color: inherit; text-decoration: none; min-height: 72px; transition: padding .2s var(--ease), background .15s;
}
.board__link:hover { background: var(--red-wash); padding-left: .8rem; }
.board__title { font-family: var(--serif); font-weight: 900; font-size: clamp(1.35rem, 3.8vw, 1.8rem); letter-spacing: .04em; }
.board__summary { color: var(--pencil); font-size: .95rem; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; max-width: 46em; }
.board__forms { display: flex; flex-wrap: wrap; gap: .1rem 0; font-size: .88rem; }
.board__form:not(:last-child)::after { content: '、'; color: var(--pencil); }
.board__stamp {
  position: absolute; right: .4rem; top: 50%; transform: translateY(-50%) rotate(-8deg);
  font-family: var(--serif); font-weight: 900; letter-spacing: .2em; font-size: 1rem;
  color: var(--red); border: 2.5px solid var(--red); padding: .15em .35em .15em .55em; border-radius: 4px;
  pointer-events: none;
}
.board__stamp--off { color: var(--pencil); border-color: var(--pencil); }
@media (max-width: 560px) {
  .board__link { padding-right: 0; padding-top: 2.8rem; }
  .board__stamp { top: 1rem; right: auto; left: 0; transform: rotate(-4deg); font-size: .85rem; }
}
.home__past { margin-top: 8px; }
.past { list-style: none; padding: 0; margin: .6rem 0 0; display: flex; flex-wrap: wrap; gap: .2rem 1.4rem; }
.past a { color: var(--pencil); min-height: 44px; display: inline-flex; align-items: center; }
.home__foot { margin-top: 48px; display: flex; justify-content: flex-end; font-size: .85rem; }
.home__foot a { color: var(--pencil); min-height: 44px; display: inline-flex; align-items: center; }
</style>
