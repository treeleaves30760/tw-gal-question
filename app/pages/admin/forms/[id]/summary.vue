<script setup lang="ts">
import { FIELD_TYPE_LABELS, type FieldType } from '#shared/schema'
import { statusLabel } from '#shared/status'

definePageMeta({ middleware: 'admin' })
const route = useRoute()
const formId = Number(route.params.id)

interface Stat {
  key: string, label: string, type: FieldType, answered: number
  options?: { value: string, label: string, count: number }[]
  otherAnswers?: { text: string, count: number }[]
  mean?: number, median?: number, min?: number, max?: number, sum?: number
  distribution?: { value: number, count: number }[]
  files?: number, earliest?: string, latest?: string, averageLength?: number
}
interface Summary {
  form: { id: number, slug: string, title: string, event: string }
  submissions: number
  items: number
  respondent: Stat[]
  groups: { key: string, title: string, count: number, statuses: Record<string, number>, fields: Stat[] }[]
}
const { data, error, refresh, status } = await useFetch<Summary>(`/api/admin/forms/${formId}/summary`)
useHead(() => ({ title: `統計：${data.value?.form.title ?? ''}｜Gal同好會後台` }))

/** 長條的比例以該欄最大值為準，0 也畫一條細線讓人知道是 0 */
const pct = (n: number, list: { count: number }[]) => {
  const max = Math.max(1, ...list.map(x => x.count))
  return `${(n / max) * 100}%`
}
const share = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}%` : '—')
const sections = computed(() => data.value
  ? [
      ...(data.value.respondent.length ? [{ key: '_r', title: '投稿人', count: data.value.submissions, statuses: {} as Record<string, number>, fields: data.value.respondent }] : []),
      ...data.value.groups
    ]
  : [])
</script>

<template>
  <AdminShell>
    <main class="adm-page">
      <nav class="adm-crumbs" aria-label="位置">
        <NuxtLink to="/admin">活動</NuxtLink><span aria-hidden="true">／</span>
        <NuxtLink :to="`/admin/forms/${formId}`">{{ data?.form.title ?? '表單' }}</NuxtLink><span aria-hidden="true">／</span><span>統計</span>
      </nav>
      <div class="adm-head">
        <h1>統計</h1>
        <div class="acts">
          <button type="button" class="btn btn--ghost btn--sm" :disabled="status === 'pending'" @click="refresh()">重新整理</button>
          <NuxtLink :to="`/admin/forms/${formId}`" class="btn btn--sm">開啟試算表</NuxtLink>
        </div>
      </div>
      <p v-if="error" class="adm-err" role="alert">{{ errorText(error, '讀不到統計') }}</p>

      <template v-if="data">
        <p class="headline">
          <b>{{ data.submissions }}</b> 份回應<template v-if="data.items !== data.submissions">，共 <b>{{ data.items }}</b> 筆</template>
          <span class="adm-muted">（不含垃圾桶）</span>
        </p>
        <p v-if="!data.submissions" class="adm-muted">還沒有人填，有回應之後這裡會列出每一題的結果。</p>

        <section v-for="sec in sections" :key="sec.key" class="sec" :aria-labelledby="`s-${sec.key}`">
          <div class="sec__head">
            <h2 :id="`s-${sec.key}`">{{ sec.title }}</h2>
            <span class="adm-muted">{{ sec.count }} 筆</span>
            <span v-for="(n, s) in sec.statuses" :key="s" class="adm-tag adm-tag--closed">{{ statusLabel(String(s)) }} {{ n }}</span>
          </div>

          <article v-for="f in sec.fields" :key="f.key" class="stat">
            <h3 class="stat__title">{{ f.label }}</h3>
            <p class="adm-muted">{{ FIELD_TYPE_LABELS[f.type] }}・{{ f.answered }} 人回答<template v-if="sec.count">（{{ share(f.answered, sec.count) }}）</template></p>

            <table v-if="f.options" class="bars">
              <caption class="sr-only">{{ f.label }}各選項的次數</caption>
              <thead class="sr-only"><tr><th scope="col">選項</th><th scope="col" aria-hidden="true">長條圖</th><th scope="col">次數</th><th scope="col">比例</th></tr></thead>
              <tbody>
                <tr v-for="o in f.options" :key="o.value" :title="`${o.label}：${o.count} 次（${share(o.count, f.answered)}）`">
                  <th scope="row" class="bars__label">{{ o.label }}</th>
                  <td class="bars__track" aria-hidden="true"><span class="bars__bar" :style="{ width: pct(o.count, f.options) }" /></td>
                  <td class="bars__num">{{ o.count }}</td>
                  <td class="bars__pct">{{ share(o.count, f.answered) }}</td>
                </tr>
              </tbody>
            </table>
            <details v-if="f.otherAnswers?.length" class="others">
              <summary>「其他」填了什麼（{{ f.otherAnswers.length }} 種）</summary>
              <ul><li v-for="o in f.otherAnswers" :key="o.text">{{ o.text }}<span v-if="o.count > 1" class="adm-muted"> ×{{ o.count }}</span></li></ul>
            </details>

            <template v-if="f.mean !== undefined">
              <dl class="nums">
                <div><dt>平均</dt><dd>{{ f.mean }}</dd></div>
                <div><dt>中位數</dt><dd>{{ f.median }}</dd></div>
                <div><dt>最小</dt><dd>{{ f.min }}</dd></div>
                <div><dt>最大</dt><dd>{{ f.max }}</dd></div>
                <div v-if="f.type === 'number'"><dt>總和</dt><dd>{{ f.sum }}</dd></div>
              </dl>
              <table v-if="f.distribution" class="bars bars--dist">
                <caption class="sr-only">{{ f.label }}的分數分布</caption>
                <thead class="sr-only"><tr><th scope="col">分數</th><th scope="col" aria-hidden="true">長條圖</th><th scope="col">人數</th><th scope="col">比例</th></tr></thead>
                <tbody>
                  <tr v-for="d in f.distribution" :key="d.value" :title="`${d.value} 分：${d.count} 人`">
                    <th scope="row" class="bars__label">{{ f.type === 'rating' ? `${d.value} 星` : d.value }}</th>
                    <td class="bars__track" aria-hidden="true"><span class="bars__bar" :style="{ width: pct(d.count, f.distribution) }" /></td>
                    <td class="bars__num">{{ d.count }}</td>
                    <td class="bars__pct">{{ share(d.count, f.answered) }}</td>
                  </tr>
                </tbody>
              </table>
            </template>
            <p v-if="f.files !== undefined" class="line">共 <b>{{ f.files }}</b> 個檔案，到試算表的單列展開可以看。</p>
            <p v-if="f.earliest" class="line">最早 <b>{{ f.earliest }}</b>，最晚 <b>{{ f.latest }}</b></p>
            <p v-if="f.averageLength !== undefined" class="line">平均 <b>{{ f.averageLength }}</b> 字，內容請看試算表。</p>
          </article>
        </section>
      </template>
    </main>
  </AdminShell>
</template>

<style scoped>
.acts { display: flex; gap: .4rem; }
.headline { margin-top: 18px; font-size: 1.15rem; }
.headline b { font-family: var(--serif); font-size: 2rem; color: var(--red); margin-right: .15em; font-variant-numeric: tabular-nums; }
.sec { margin-top: 36px; border-top: 3px double var(--ink); padding-top: 14px; }
.sec__head { display: flex; align-items: baseline; gap: .4rem .8rem; flex-wrap: wrap; }
.sec__head h2 { font-size: 1.35rem; letter-spacing: .06em; }
.stat { padding: 18px 0; border-bottom: 1px solid var(--rule); }
.stat__title { font-size: 1.05rem; font-family: var(--sans); font-weight: 700; }
.bars { width: 100%; max-width: 720px; border-collapse: separate; border-spacing: 0 4px; margin-top: 10px; font-size: .92rem; }
.bars__label { text-align: left; font-weight: 500; width: 30%; padding-right: .8rem; overflow-wrap: anywhere; }
.bars__track { width: 55%; }
.bars__bar { display: block; height: 14px; min-width: 2px; background: var(--red); border-radius: 0 4px 4px 0; }
.bars__num { width: 3.5em; text-align: right; font-variant-numeric: tabular-nums; font-weight: 700; padding-left: .6rem; }
.bars__pct { width: 4em; text-align: right; color: var(--pencil); font-variant-numeric: tabular-nums; }
.bars tr:hover .bars__bar { background: var(--red-ink); }
.bars--dist .bars__label { width: 5em; font-variant-numeric: tabular-nums; }
.nums { display: flex; flex-wrap: wrap; gap: .4rem 1.8rem; margin: 10px 0 0; }
.nums div { display: flex; flex-direction: column; }
.nums dt { font-size: .8rem; color: var(--pencil); }
.nums dd { margin: 0; font-family: var(--serif); font-weight: 900; font-size: 1.4rem; font-variant-numeric: tabular-nums; }
.others { margin-top: 8px; font-size: .9rem; }
.others summary { cursor: pointer; color: var(--pencil); min-height: 32px; }
.others ul { margin: .3rem 0 0; padding-left: 1.2rem; columns: 2 16rem; }
.line { margin-top: 8px; }
</style>
