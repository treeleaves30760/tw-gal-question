<script setup lang="ts">
import { CONDITION_OP_LABELS, hasOptions, isNumeric, type Condition, type ConditionOp, type FormField } from '#shared/schema'

/**
 * 「什麼時候顯示」編輯器。簡單條件（一個欄位、一個比較）用選單；
 * all／any／not 組合的複雜條件改用 JSON 編輯，避免把使用者寫好的條件弄壞。
 */
export interface ConditionSource { ref: string, label: string, field: FormField }
const cond = defineModel<Condition | undefined>()
const props = defineProps<{ sources: ConditionSource[], idBase: string }>()

const isLeaf = (c: Condition | undefined): c is Extract<Condition, { field: string }> => Boolean(c && 'field' in c)
const advanced = ref(Boolean(cond.value && !isLeaf(cond.value)))
const json = ref(cond.value ? JSON.stringify(cond.value, null, 2) : '')
const jsonError = ref('')

const leaf = computed(() => (isLeaf(cond.value) ? cond.value : null))
const source = computed(() => props.sources.find(s => s.ref === leaf.value?.field))
const ops = computed<ConditionOp[]>(() => {
  const f = source.value?.field
  if (!f) return ['filled', 'empty']
  if (f.type === 'checkbox') return ['includes', 'excludes', 'in', 'notIn', 'filled', 'empty']
  if (hasOptions(f)) return ['eq', 'neq', 'in', 'notIn', 'filled', 'empty']
  if (isNumeric(f)) return ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'filled', 'empty']
  return ['eq', 'neq', 'filled', 'empty']
})
const multi = computed(() => ['in', 'notIn', 'includes', 'excludes'].includes(leaf.value?.op ?? ''))
const needsValue = computed(() => !['filled', 'empty'].includes(leaf.value?.op ?? ''))

function enable(on: boolean) {
  if (!on) { cond.value = undefined; advanced.value = false; return }
  const first = props.sources[props.sources.length - 1]
  if (!first) return
  cond.value = hasOptions(first.field)
    ? { field: first.ref, op: first.field.type === 'checkbox' ? 'includes' : 'eq', value: first.field.type === 'checkbox' ? [first.field.options?.[0]?.value ?? ''] : first.field.options?.[0]?.value ?? '' }
    : { field: first.ref, op: 'filled' }
}
function patch(next: Partial<Extract<Condition, { field: string }>>) {
  if (!leaf.value) return
  const merged = { ...leaf.value, ...next }
  // 換欄位或換比較方式時，值的形狀要跟著變
  if (next.field !== undefined || next.op !== undefined) {
    const src = props.sources.find(s => s.ref === merged.field)?.field
    const isMulti = ['in', 'notIn', 'includes', 'excludes'].includes(merged.op)
    if (!ops.value.includes(merged.op) && next.field !== undefined) {
      merged.op = src?.type === 'checkbox' ? 'includes' : src && hasOptions(src) ? 'eq' : 'filled'
    }
    if (['filled', 'empty'].includes(merged.op)) delete merged.value
    else if (isMulti && !Array.isArray(merged.value)) merged.value = merged.value !== undefined && merged.value !== '' ? [String(merged.value)] : []
    else if (!isMulti && Array.isArray(merged.value)) merged.value = merged.value[0] ?? ''
    else if (merged.value === undefined) merged.value = src && hasOptions(src) ? src.options?.[0]?.value ?? '' : ''
  }
  cond.value = merged
}
function toggleValue(v: string) {
  const list = new Set(Array.isArray(leaf.value?.value) ? leaf.value!.value.map(String) : [])
  if (list.has(v)) list.delete(v)
  else list.add(v)
  patch({ value: [...list] })
}
function applyJson() {
  jsonError.value = ''
  if (!json.value.trim()) { cond.value = undefined; return }
  try { cond.value = JSON.parse(json.value) } catch { jsonError.value = 'JSON 格式不正確' }
}
watch(advanced, (on) => { if (on) json.value = cond.value ? JSON.stringify(cond.value, null, 2) : '' })
</script>

<template>
  <div class="ce">
    <label class="ce__toggle">
      <input type="checkbox" :checked="Boolean(cond)" :disabled="!sources.length && !cond" @change="enable(($event.target as HTMLInputElement).checked)">
      只在特定條件下顯示
    </label>
    <p v-if="!sources.length && !cond" class="ce__hint">要先在前面放一個欄位，才能拿它當條件。</p>

    <template v-if="cond && !advanced && leaf">
      <div class="ce__row">
        <span class="ce__word">當</span>
        <select class="ce__in" :aria-label="`${idBase} 條件欄位`" :value="leaf.field" @change="patch({ field: ($event.target as HTMLSelectElement).value })">
          <option v-for="s in sources" :key="s.ref" :value="s.ref">{{ s.label }}</option>
          <option v-if="!source" :value="leaf.field">（找不到：{{ leaf.field }}）</option>
        </select>
        <select class="ce__in" aria-label="比較方式" :value="leaf.op" @change="patch({ op: ($event.target as HTMLSelectElement).value as ConditionOp })">
          <option v-for="op in ops" :key="op" :value="op">{{ CONDITION_OP_LABELS[op] }}</option>
        </select>
        <template v-if="needsValue">
          <template v-if="source && hasOptions(source.field)">
            <div v-if="multi" class="ce__opts" role="group" aria-label="選項">
              <label v-for="o in source.field.options" :key="o.value" class="ce__opt">
                <input type="checkbox" :checked="Array.isArray(leaf.value) && leaf.value.map(String).includes(o.value)" @change="toggleValue(o.value)">{{ o.label }}
              </label>
            </div>
            <select v-else class="ce__in" aria-label="選項" :value="String(leaf.value ?? '')" @change="patch({ value: ($event.target as HTMLSelectElement).value })">
              <option v-for="o in source.field.options" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </template>
          <input
            v-else
            class="ce__in"
            aria-label="比較的值"
            :type="source && isNumeric(source.field) ? 'number' : 'text'"
            :value="String(leaf.value ?? '')"
            @input="patch({ value: source && isNumeric(source.field) ? Number(($event.target as HTMLInputElement).value) : ($event.target as HTMLInputElement).value })"
          >
        </template>
        <span class="ce__word">時顯示</span>
      </div>
    </template>

    <div v-if="cond && (advanced || !leaf)" class="ce__json">
      <textarea v-model="json" class="ce__code" rows="5" spellcheck="false" aria-label="條件 JSON" @blur="applyJson" />
      <p class="ce__hint">格式：{"field":"欄位代號","op":"eq","value":"選項值"}，組合用 {"all":[…]}、{"any":[…]}、{"not":{…}}。投稿人欄位寫 respondent.代號。</p>
      <p v-if="jsonError" class="ce__err" role="alert">{{ jsonError }}</p>
    </div>
    <button v-if="cond" type="button" class="ce__mode" @click="advanced = !advanced">{{ advanced ? '用選單編輯' : '用 JSON 編輯（可以組合多個條件）' }}</button>
  </div>
</template>

<style scoped>
.ce { display: grid; gap: .4rem; grid-column: 1 / -1; }
.ce__toggle { display: inline-flex; align-items: center; gap: .4rem; font-size: .88rem; font-weight: 700; min-height: 36px; cursor: pointer; }
.ce__toggle input { width: 18px; height: 18px; accent-color: var(--red); }
.ce__row { display: flex; flex-wrap: wrap; gap: .4rem; align-items: center; }
.ce__word { font-size: .88rem; color: var(--pencil); }
.ce__in { min-height: 36px; border: 1.5px solid var(--rule); border-radius: 3px; background: var(--paper-hi); padding: 0 .5rem; font-size: .88rem; max-width: 100%; }
.ce__opts { display: flex; flex-wrap: wrap; gap: .2rem .8rem; }
.ce__opt { display: inline-flex; align-items: center; gap: .3rem; font-size: .88rem; min-height: 32px; }
.ce__code { width: 100%; font-family: ui-monospace, 'SF Mono', Menlo, monospace; font-size: .8rem; border: 1.5px solid var(--rule); border-radius: 3px; background: var(--paper-hi); padding: .4rem .5rem; }
.ce__hint { font-size: .78rem; color: var(--pencil); }
.ce__err { color: var(--red); font-weight: 700; font-size: .85rem; }
.ce__mode { justify-self: start; border: 0; background: none; color: var(--pencil); font-size: .8rem; text-decoration: underline; cursor: pointer; min-height: 32px; padding: 0; }
</style>
