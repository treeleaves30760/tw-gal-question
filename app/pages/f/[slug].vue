<script setup lang="ts">
const route = useRoute()
const slug = computed(() => String(route.params.slug))
const { data: form, error } = await useFetch(() => `/api/forms/${slug.value}`, { key: `form-${slug.value}` })
useHead(() => ({ title: form.value?.title ?? 'Gal同好會題目徵集' }))
</script>

<template>
  <ExamForm v-if="form" :form="form" />
  <NotFound v-else :message="error?.statusCode === 404 ? '找不到這份徵集，網址可能打錯了。' : '暫時讀不到表單，請稍後重新整理。'" />
</template>
