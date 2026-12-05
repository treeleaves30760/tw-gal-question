<script setup lang="ts">
const { data: form, error } = await useFetch('/api/forms/default', { key: 'form-default' })
useHead(() => ({ title: form.value?.title ?? 'Gal同好會題目徵集' }))
</script>

<template>
  <ExamForm v-if="form" :form="form" />
  <NotFound v-else :message="error?.statusCode === 404 ? '目前沒有開放中的徵集。' : '暫時讀不到表單，請稍後重新整理。'" />
</template>
