<script setup lang="ts">
useHead({ title: '主辦登入｜Gal同好會題目徵集' })
const route = useRoute()
const username = ref('')
const password = ref('')
const error = ref('')
const busy = ref(false)
const { load } = useAdmin()

async function submit() {
  if (busy.value) return
  error.value = ''
  if (!username.value || !password.value) { error.value = '請輸入帳號與密碼'; return }
  busy.value = true
  try {
    await $fetch('/api/admin/login', { method: 'POST', body: { username: username.value, password: password.value } })
    await load()
    const next = String(route.query.next || '')
    await navigateTo(next.startsWith('/admin') ? next : '/admin')
  } catch (err) {
    error.value = errorText(err, '登入失敗，請再試一次')
    password.value = ''
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main class="login">
    <form class="login__card paper-grain" novalidate @submit.prevent="submit">
      <p class="login__mark" aria-hidden="true">卷</p>
      <h1>主辦登入</h1>
      <p class="login__sub">整理投稿、改狀態、算統計都在這裡。</p>
      <label class="login__label" for="u">帳號</label>
      <input id="u" v-model="username" class="login__input" autocomplete="username" autocapitalize="off" spellcheck="false" required>
      <label class="login__label" for="p">密碼</label>
      <input id="p" v-model="password" class="login__input" type="password" autocomplete="current-password" required>
      <p v-if="error" class="login__error" role="alert">{{ error }}</p>
      <button class="btn btn--red login__btn" type="submit" :disabled="busy">{{ busy ? '登入中…' : '登入' }}</button>
      <NuxtLink to="/" class="login__back">回到投稿頁</NuxtLink>
    </form>
  </main>
</template>

<style scoped>
.login { min-height: 100vh; display: grid; place-items: center; padding: 24px 16px; }
.login__card { width: min(400px, 100%); padding: 40px 32px 28px; box-shadow: var(--shadow); display: flex; flex-direction: column; }
.login__mark { width: 52px; height: 52px; display: grid; place-items: center; border: 2.5px solid var(--red); color: var(--red); border-radius: 50%; font-family: var(--serif); font-weight: 900; font-size: 1.3rem; transform: rotate(-8deg); margin-bottom: 18px; }
h1 { font-size: 1.7rem; letter-spacing: .1em; }
.login__sub { color: var(--pencil); font-size: .92rem; margin: .3rem 0 1.4rem; }
.login__label { font-weight: 700; font-size: .92rem; margin-top: .8rem; }
.login__input { min-height: 46px; border: 0; border-bottom: 1.5px solid var(--ink); background: transparent; font-size: 1.05rem; padding: .3rem .15rem; }
.login__input:focus-visible { box-shadow: none; border-bottom-color: var(--red); background: var(--red-wash); outline: 2px solid transparent; }
.login__error { color: var(--red); font-weight: 700; margin-top: 1rem; font-size: .92rem; }
.login__btn { margin-top: 1.6rem; }
.login__back { margin-top: 1rem; align-self: center; font-size: .88rem; color: var(--pencil); min-height: 40px; display: inline-flex; align-items: center; }
</style>
