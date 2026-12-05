<script setup lang="ts">
import { FIELD_TYPES, FIELD_TYPE_LABELS, type FormField } from '#shared/schema'

const props = defineProps<{ field: FormField, index: number, total: number }>()
const emit = defineEmits<{ move: [delta: number], remove: [] }>()
const f = props.field
const hasOptions = computed(() => f.type === 'select' || f.type === 'radio' || f.type === 'checkbox')
const open = ref(false)

watch(() => f.type, (t) => {
  if ((t === 'select' || t === 'radio' || t === 'checkbox') && !f.options?.length) {
    f.options = [{ value: 'a', label: '選項一' }, { value: 'b', label: '選項二' }]
  }
})
function addOption() {
  const list = f.options ?? (f.options = [])
  let n = list.length + 1
  while (list.some(o => o.value === `o${n}`)) n++
  list.push({ value: `o${n}`, label: `選項${n}` })
}
const uid = `fe-${f.key}`
</script>

<template>
  <li class="fe" :class="{ 'fe--open': open }">
    <div class="fe__row">
      <input v-model="f.label" class="fe__label" :aria-label="`第 ${index + 1} 個欄位的標題`" placeholder="欄位標題">
      <select v-model="f.type" class="fe__type" aria-label="題型">
        <option v-for="t in FIELD_TYPES" :key="t" :value="t">{{ FIELD_TYPE_LABELS[t] }}</option>
      </select>
      <label class="fe__check"><input v-model="f.required" type="checkbox">必填</label>
      <div class="fe__tools">
        <button type="button" class="ico" :disabled="index === 0" aria-label="上移" @click="emit('move', -1)">↑</button>
        <button type="button" class="ico" :disabled="index === total - 1" aria-label="下移" @click="emit('move', 1)">↓</button>
        <button type="button" class="ico" :aria-expanded="open" :aria-controls="uid" aria-label="更多設定" @click="open = !open">⋯</button>
        <button type="button" class="ico ico--del" aria-label="刪除這個欄位" @click="emit('remove')">✕</button>
      </div>
    </div>
    <div v-if="hasOptions" class="fe__opts">
      <div v-for="(o, i) in f.options" :key="i" class="fe__opt">
        <span class="fe__bullet" aria-hidden="true">{{ f.type === 'checkbox' ? '□' : '（　）' }}</span>
        <input v-model="o.label" :aria-label="`選項 ${i + 1}`">
        <label v-if="f.type !== 'checkbox'" class="fe__check fe__check--sm"><input v-model="o.other" type="checkbox">要補充說明</label>
        <button type="button" class="ico ico--del" :aria-label="`刪除選項 ${o.label}`" :disabled="(f.options?.length ?? 0) <= 1" @click="f.options!.splice(i, 1)">✕</button>
      </div>
      <button type="button" class="fe__add" @click="addOption">＋ 新增選項</button>
      <label v-if="f.options?.some(o => o.other)" class="fe__wide">補充說明的欄名<input v-model="f.otherLabel" placeholder="例：單元名稱"></label>
    </div>
    <div v-if="open" :id="uid" class="fe__more">
      <label class="fe__wide">說明文字<textarea v-model="f.help" rows="2" placeholder="顯示在欄位標題下方" /></label>
      <label>提示文字<input v-model="f.placeholder" placeholder="空白欄位裡的淡色範例"></label>
      <label v-if="f.type === 'text' || f.type === 'textarea'">字數上限<input v-model.number="f.maxLength" type="number" min="1" max="20000" :placeholder="f.type === 'textarea' ? '4000' : '200'"></label>
      <label class="fe__check"><input v-model="f.half" type="checkbox">桌面版佔半欄</label>
    </div>
  </li>
</template>

<style scoped>
.fe { padding: 12px 0; border-bottom: 1px solid var(--rule); list-style: none; }
.fe__row { display: grid; grid-template-columns: 1fr auto auto auto; gap: .5rem; align-items: center; }
@media (max-width: 600px) { .fe__row { grid-template-columns: 1fr auto; } .fe__tools { grid-column: 1 / -1; justify-content: flex-end; } }
.fe__label { min-height: 40px; border: 0; border-bottom: 1.5px solid var(--ink); background: transparent; font-weight: 700; font-size: 1rem; min-width: 0; }
.fe__type, .fe input:not([type=checkbox]), .fe textarea { min-height: 38px; border: 1.5px solid var(--rule); border-radius: 3px; background: var(--paper-hi); padding: 0 .5rem; font-size: .9rem; }
.fe textarea { padding: .4rem .5rem; resize: vertical; }
.fe__check { display: inline-flex; align-items: center; gap: .3rem; font-size: .88rem; white-space: nowrap; min-height: 40px; cursor: pointer; }
.fe__check input { width: 18px; height: 18px; accent-color: var(--red); }
.fe__check--sm { font-size: .8rem; color: var(--pencil); }
.fe__tools { display: flex; gap: .1rem; }
.ico { width: 36px; height: 36px; border: 0; border-radius: 3px; background: transparent; cursor: pointer; color: var(--pencil); }
.ico:hover:not([disabled]) { background: var(--red-wash); color: var(--ink); }
.ico--del:hover:not([disabled]) { color: var(--red); }
.ico[disabled] { opacity: .3; cursor: default; }
.fe__opts { margin: 8px 0 0 .4rem; display: flex; flex-direction: column; gap: .3rem; }
.fe__opt { display: flex; align-items: center; gap: .4rem; }
.fe__opt input:not([type=checkbox]) { flex: 1; min-width: 0; }
.fe__bullet { color: var(--pencil); font-family: var(--serif); font-size: .85rem; white-space: nowrap; }
.fe__add { align-self: flex-start; min-height: 36px; border: 0; background: transparent; color: var(--red); font-weight: 700; cursor: pointer; padding: 0 .3rem; }
.fe__more { display: grid; grid-template-columns: 1fr 1fr; gap: .7rem 1rem; margin-top: 10px; padding: 12px; background: var(--red-wash); border-radius: 3px; }
.fe__more label, .fe__wide { display: flex; flex-direction: column; gap: .25rem; font-size: .84rem; font-weight: 700; }
.fe__more .fe__check { flex-direction: row; align-self: end; }
.fe__wide { grid-column: 1 / -1; }
</style>
