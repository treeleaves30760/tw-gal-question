<script setup lang="ts">
defineProps<{ wide?: boolean }>()
const { me, logout } = useAdmin()
const route = useRoute()
</script>

<template>
  <div class="shell" :class="{ 'shell--wide': wide }">
    <header class="bar">
      <NuxtLink to="/admin" class="bar__brand">
        <span class="bar__mark" aria-hidden="true">卷</span>
        <span>Gal同好會・後台</span>
      </NuxtLink>
      <nav class="bar__nav" aria-label="後台">
        <NuxtLink to="/admin" :aria-current="route.path === '/admin' || route.path.startsWith('/admin/events') || route.path.startsWith('/admin/forms') ? 'page' : undefined">活動</NuxtLink>
        <NuxtLink to="/admin/tokens" :aria-current="route.path === '/admin/tokens' ? 'page' : undefined">API</NuxtLink>
        <NuxtLink to="/admin/accounts" :aria-current="route.path === '/admin/accounts' ? 'page' : undefined">管理員</NuxtLink>
      </nav>
      <div class="bar__me">
        <span v-if="me" class="bar__name">{{ me.displayName }}</span>
        <button type="button" class="btn btn--ghost btn--sm" @click="logout">登出</button>
      </div>
    </header>
    <slot />
  </div>
</template>

<style scoped>
.shell { min-height: 100vh; background: var(--paper); }
.bar {
  position: sticky; top: 0; z-index: 30;
  display: flex; align-items: center; gap: 1.2rem; padding: 0 clamp(12px, 2vw, 24px);
  height: 52px; background: var(--paper); border-bottom: 1.5px solid var(--ink);
}
.bar__brand { display: flex; align-items: center; gap: .6rem; font-family: var(--serif); font-weight: 900; text-decoration: none; letter-spacing: .06em; white-space: nowrap; }
.bar__mark { display: grid; place-items: center; width: 30px; height: 30px; border: 2px solid var(--red); color: var(--red); border-radius: 50%; font-size: .9rem; transform: rotate(-8deg); }
.bar__nav { display: flex; gap: .2rem; }
.bar__nav a { padding: .4rem .75rem; text-decoration: none; border-radius: 3px; color: var(--pencil); font-weight: 500; min-height: 40px; display: inline-flex; align-items: center; }
.bar__nav a:hover { color: var(--ink); background: var(--red-wash); }
.bar__nav a[aria-current='page'] { color: var(--ink); font-weight: 700; box-shadow: inset 0 -2px 0 var(--red); border-radius: 0; }
.bar__me { margin-left: auto; display: flex; align-items: center; gap: .4rem; font-size: .9rem; }
.bar__name { color: var(--pencil); }
@media (max-width: 560px) { .bar__brand span:last-child, .bar__name { display: none; } }
</style>
