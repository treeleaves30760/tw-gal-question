<script setup lang="ts">
defineProps<{ message: string }>()
</script>

<template>
  <main class="nf paper-grain">
    <p class="nf__mark" aria-hidden="true">？</p>
    <h1>{{ message }}</h1>
    <NuxtLink to="/" class="btn">回到首頁</NuxtLink>
  </main>
</template>

<style scoped>
.nf { max-width: 560px; margin: 10vh auto; padding: 48px 24px; text-align: center; box-shadow: var(--shadow); }
.nf__mark { font-family: var(--serif); font-size: 5rem; color: var(--red); line-height: 1; margin-bottom: 1rem; }
.nf h1 { font-size: 1.3rem; margin-bottom: 1.6rem; }
</style>
