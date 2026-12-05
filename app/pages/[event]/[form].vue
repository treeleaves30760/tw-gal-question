<script setup lang="ts">
import type { PublicForm } from '~/components/FormView.vue'

const route = useRoute()
const path = computed(() => `/api/p/${String(route.params.event)}/${String(route.params.form)}`)
const { data: form, error } = await useFetch<PublicForm>(path, { key: path.value })
useHead(() => ({
  title: form.value ? `${form.value.title}｜${form.value.event.title}` : 'Gal同好會',
  meta: form.value?.schema.intro ? [{ name: 'description', content: form.value.schema.intro.slice(0, 140) }, { property: 'og:title', content: form.value.title }] : []
}))
</script>

<template>
  <FormView v-if="form" :form="form" />
  <NotFound v-else :message="error?.statusCode === 404 ? '找不到這份表單，網址可能打錯了。' : '暫時讀不到表單，請稍後重新整理。'" />
</template>
