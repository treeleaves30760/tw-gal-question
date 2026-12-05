<script setup lang="ts">
import {
  FIELD_TYPES, FIELD_TYPE_LABELS, FILE_ACCEPT_LABELS, MAX_FILES, MAX_FILE_MB, hasOptions as typeHasOptions, isBlock,
  type FormField
} from '#shared/schema'
import type { ConditionSource } from './ConditionEditor.vue'

const props = defineProps<{ field: FormField, index: number, total: number, sources: ConditionSource[], issues?: string[] }>()
const emit = defineEmits<{ move: [delta: number], remove: [] }>()
const f = props.field
const hasOptions = computed(() => typeHasOptions(f))
const block = computed(() => isBlock(f))
const open = ref(false)

watch(() => f.type, (t) => {
  if (typeHasOptions({ type: t }) && !f.options?.length) {
    f.options = [{ value: 'a', label: '選項一' }, { value: 'b', label: '選項二' }]
  }
  if (isBlock({ type: t })) delete f.required
  if (t === 'note' && !f.help) f.help = '在這裡寫說明文字'
  if (t === 'scale') { f.min ??= 1; f.max ??= 5 }
  if (t === 'rating') f.max ??= 5
  if (t === 'file') { f.accept ??= 'image'; f.maxFiles ??= 1; f.maxSizeMB ??= 5 }
  open.value = ['scale', 'rating', 'file', 'image', 'number', 'note'].includes(t) || open.value
})
function addOption() {
  const list = f.options ?? (f.options = [])
  let n = list.length + 1
  while (list.some(o => o.value === `o${n}`)) n++
  list.push({ value: `o${n}`, label: `選項${n}` })
}
const num = (key: 'min' | 'max' | 'step' | 'maxLength' | 'maxFiles' | 'maxSizeMB', v: string) => {
  if (v === '') delete f[key]
  else f[key] = Number(v)
}
const uid = `fe-${f.key}`

const uploading = ref(false)
const uploadError = ref('')
async function uploadImage(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  uploading.value = true
  uploadError.value = ''
  try {
    const body = new FormData()
    body.append('file', file)
    const res = await $fetch<{ id: string }>('/api/admin/assets', { method: 'POST', body })
    f.image = res.id
  } catch (err) { uploadError.value = errorText(err, '上傳失敗') } finally { uploading.value = false; input.value = '' }
}
</script>

<template>
  <li class="fe" :class="{ 'fe--open': open, 'fe--bad': issues?.length, 'fe--block': block }">
    <div class="fe__row">
      <input
        v-model="f.label"
        class="fe__label"
        :aria-label="`第 ${index + 1} 個欄位的標題`"
        :placeholder="f.type === 'note' ? '標題（可不填）' : f.type === 'image' ? '圖說（可不填）' : '欄位標題'"
      >
      <select v-model="f.type" class="fe__type" aria-label="題型">
        <optgroup label="作答">
          <option v-for="t in FIELD_TYPES.filter(t => !isBlock({ type: t }))" :key="t" :value="t">{{ FIELD_TYPE_LABELS[t] }}</option>
        </optgroup>
        <optgroup label="版面">
          <option v-for="t in FIELD_TYPES.filter(t => isBlock({ type: t }))" :key="t" :value="t">{{ FIELD_TYPE_LABELS[t] }}</option>
        </optgroup>
      </select>
      <label v-if="!block" class="fe__check"><input v-model="f.required" type="checkbox">必填</label>
      <span v-else />
      <div class="fe__tools">
        <button type="button" class="ico" :disabled="index === 0" aria-label="上移" @click="emit('move', -1)">↑</button>
        <button type="button" class="ico" :disabled="index === total - 1" aria-label="下移" @click="emit('move', 1)">↓</button>
        <button type="button" class="ico" :class="{ 'ico--on': f.showIf }" :aria-expanded="open" :aria-controls="uid" :aria-label="f.showIf ? '更多設定（有顯示條件）' : '更多設定'" @click="open = !open">⋯</button>
        <button type="button" class="ico ico--del" aria-label="刪除這個欄位" @click="emit('remove')">✕</button>
      </div>
    </div>
    <p v-if="f.showIf && !open" class="fe__cond">有顯示條件</p>
    <ul v-if="issues?.length" class="fe__issues"><li v-for="m in issues" :key="m">{{ m }}</li></ul>

    <div v-if="f.type === 'note'" class="fe__wide fe__note">
      <textarea v-model="f.help" rows="3" aria-label="說明文字" placeholder="這段文字會原樣顯示在表單裡" />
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
      <template v-if="f.type === 'image'">
        <div class="fe__wide fe__img">
          <img v-if="f.image" :src="`/api/assets/${f.image}`" alt="">
          <label class="btn btn--sm fe__pick">
            <input class="sr-only" type="file" accept="image/png,image/jpeg,image/gif,image/webp" :disabled="uploading" @change="uploadImage">
            {{ uploading ? '上傳中…' : f.image ? '換一張圖' : '上傳圖片' }}
          </label>
          <p v-if="uploadError" class="fe__err" role="alert">{{ uploadError }}</p>
        </div>
        <label class="fe__wide">替代文字<input v-model="f.alt" maxlength="300" placeholder="描述圖片內容，給看不到圖的人"></label>
      </template>
      <label v-if="f.type !== 'note'" class="fe__wide">{{ f.type === 'heading' ? '副標' : '說明文字' }}<textarea v-model="f.help" rows="2" placeholder="顯示在標題下方" /></label>

      <template v-if="['text', 'textarea', 'number', 'email', 'url'].includes(f.type)">
        <label>提示文字<input v-model="f.placeholder" placeholder="空白欄位裡的淡色範例"></label>
      </template>
      <label v-if="f.type === 'text' || f.type === 'textarea'">字數上限<input :value="f.maxLength ?? ''" type="number" min="1" max="20000" :placeholder="f.type === 'textarea' ? '4000' : '200'" @input="num('maxLength', ($event.target as HTMLInputElement).value)"></label>

      <template v-if="f.type === 'number'">
        <label>最小值<input :value="f.min ?? ''" type="number" @input="num('min', ($event.target as HTMLInputElement).value)"></label>
        <label>最大值<input :value="f.max ?? ''" type="number" @input="num('max', ($event.target as HTMLInputElement).value)"></label>
        <label>間隔<input :value="f.step ?? ''" type="number" min="0" step="any" placeholder="例：1 代表只收整數" @input="num('step', ($event.target as HTMLInputElement).value)"></label>
        <label>單位<input v-model="f.unit" maxlength="10" placeholder="例：人、題、元"></label>
      </template>

      <template v-if="f.type === 'scale'">
        <label>從<select :value="f.min ?? 1" @change="f.min = Number(($event.target as HTMLSelectElement).value)"><option :value="0">0</option><option :value="1">1</option></select></label>
        <label>到<select :value="f.max ?? 5" @change="f.max = Number(($event.target as HTMLSelectElement).value)"><option v-for="n in 9" :key="n" :value="n + 1">{{ n + 1 }}</option></select></label>
        <label>左端文字<input v-model="f.minLabel" maxlength="20" placeholder="例：完全不同意"></label>
        <label>右端文字<input v-model="f.maxLabel" maxlength="20" placeholder="例：非常同意"></label>
      </template>

      <label v-if="f.type === 'rating'">最高幾顆星<select :value="f.max ?? 5" @change="f.max = Number(($event.target as HTMLSelectElement).value)"><option v-for="n in 8" :key="n" :value="n + 2">{{ n + 2 }}</option></select></label>

      <template v-if="f.type === 'file'">
        <label>可以上傳<select v-model="f.accept"><option v-for="(l, k) in FILE_ACCEPT_LABELS" :key="k" :value="k">{{ l }}</option></select></label>
        <label>最多幾個<input :value="f.maxFiles ?? 1" type="number" min="1" :max="MAX_FILES" @input="num('maxFiles', ($event.target as HTMLInputElement).value)"></label>
        <label>每個上限（MB）<input :value="f.maxSizeMB ?? 5" type="number" min="1" :max="MAX_FILE_MB" @input="num('maxSizeMB', ($event.target as HTMLInputElement).value)"></label>
      </template>

      <label v-if="!block" class="fe__check"><input v-model="f.half" type="checkbox">桌面版佔半欄</label>
      <ConditionEditor v-model="f.showIf" :sources="sources" :id-base="f.label" />
      <p class="fe__key">欄位代號 <code>{{ f.key }}</code>（資料以它儲存，API 與條件用它指這個欄位）</p>
    </div>
  </li>
</template>

<style scoped>
.fe { padding: 12px 0; border-bottom: 1px solid var(--rule); list-style: none; }
.fe--bad { box-shadow: inset 3px 0 0 var(--red); padding-left: 10px; }
.fe--block .fe__label { font-weight: 500; font-style: italic; }
.fe__row { display: grid; grid-template-columns: 1fr auto auto auto; gap: .5rem; align-items: center; }
@media (max-width: 600px) { .fe__row { grid-template-columns: 1fr auto; } .fe__tools { grid-column: 1 / -1; justify-content: flex-end; } }
.fe__label { min-height: 40px; border: 0; border-bottom: 1.5px solid var(--ink); background: transparent; font-weight: 700; font-size: 1rem; min-width: 0; }
.fe__type, .fe input:not([type=checkbox]), .fe textarea, .fe select { min-height: 38px; border: 1.5px solid var(--rule); border-radius: 3px; background: var(--paper-hi); padding: 0 .5rem; font-size: .9rem; min-width: 0; }
.fe textarea { padding: .4rem .5rem; resize: vertical; width: 100%; }
.fe__check { display: inline-flex; align-items: center; gap: .3rem; font-size: .88rem; white-space: nowrap; min-height: 40px; cursor: pointer; }
.fe__check input { width: 18px; height: 18px; accent-color: var(--red); }
.fe__check--sm { font-size: .8rem; color: var(--pencil); }
.fe__tools { display: flex; gap: .1rem; }
.ico { width: 36px; height: 36px; border: 0; border-radius: 3px; background: transparent; cursor: pointer; color: var(--pencil); }
.ico:hover:not([disabled]) { background: var(--red-wash); color: var(--ink); }
.ico--on { color: var(--red); font-weight: 900; }
.ico--del:hover:not([disabled]) { color: var(--red); }
.ico[disabled] { opacity: .3; cursor: default; }
.fe__cond { font-size: .78rem; color: var(--red); margin-top: .2rem; }
.fe__issues { margin: .4rem 0 0; padding-left: 1.1rem; color: var(--red); font-size: .84rem; font-weight: 700; }
.fe__note { margin-top: 8px; }
.fe__opts { margin: 8px 0 0 .4rem; display: flex; flex-direction: column; gap: .3rem; }
.fe__opt { display: flex; align-items: center; gap: .4rem; }
.fe__opt input:not([type=checkbox]) { flex: 1; min-width: 0; }
.fe__bullet { color: var(--pencil); font-family: var(--serif); font-size: .85rem; white-space: nowrap; }
.fe__add { align-self: flex-start; min-height: 36px; border: 0; background: transparent; color: var(--red); font-weight: 700; cursor: pointer; padding: 0 .3rem; }
.fe__more { display: grid; grid-template-columns: 1fr 1fr; gap: .7rem 1rem; margin-top: 10px; padding: 12px; background: var(--red-wash); border-radius: 3px; }
.fe__more label:not(.fe__check):not(.fe__pick), .fe__wide { display: flex; flex-direction: column; gap: .25rem; font-size: .84rem; font-weight: 700; }
.fe__more .fe__check { flex-direction: row; align-self: end; }
.fe__wide { grid-column: 1 / -1; }
.fe__img { display: flex; flex-direction: row !important; gap: .8rem; align-items: center; flex-wrap: wrap; }
.fe__img img { max-width: 180px; max-height: 110px; border: 1px solid var(--rule); }
.fe__pick { cursor: pointer; }
.fe__err { color: var(--red); font-weight: 700; font-size: .85rem; }
.fe__key { grid-column: 1 / -1; font-size: .76rem; color: var(--pencil); }
.fe__key code { font-size: .9em; }
</style>
