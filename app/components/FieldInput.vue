<script setup lang="ts">
import { fieldMax, fileLimit, otherKey, ratingMax, scaleRange, type Answers, type FormField } from '#shared/schema'
import { FORM_CTX, type FileMeta } from '~/utils/form-ctx'

const props = defineProps<{
  field: FormField
  answers: Answers
  /** 錯誤路徑前綴，例如 questions.0 或 respondent */
  path: string
  errors: Record<string, string>
  idBase: string
  /** 排在考卷頁首「姓名」格時，用比較緊湊的樣式 */
  inline?: boolean
}>()

const id = computed(() => `${props.idBase}-${props.field.key}`)
const errorKey = computed(() => `${props.path}.${props.field.key}`)
const error = computed(() => props.errors[errorKey.value])
const otherError = computed(() => props.errors[`${errorKey.value}__other`])

const text = computed({
  get: () => String(props.answers[props.field.key] ?? ''),
  set: (v: string) => { props.answers[props.field.key] = v }
})
const other = computed({
  get: () => String(props.answers[otherKey(props.field.key)] ?? ''),
  set: (v: string) => { props.answers[otherKey(props.field.key)] = v }
})
const list = computed<string[]>(() => {
  const v = props.answers[props.field.key]
  return Array.isArray(v) ? v : []
})
function toggle(value: string) {
  const next = new Set(list.value)
  if (next.has(value)) next.delete(value)
  else next.add(value)
  props.answers[props.field.key] = (props.field.options ?? []).map(o => o.value).filter(v => next.has(v))
}

const ctx = inject(FORM_CTX, null)
const exam = computed(() => (ctx?.preset.value ?? 'exam') === 'exam')
const isBlockType = computed(() => ['heading', 'note', 'image'].includes(props.field.type))

/* 刻度與評分 */
const steps = computed(() => {
  if (props.field.type === 'scale') { const [lo, hi] = scaleRange(props.field); return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i) }
  return Array.from({ length: ratingMax(props.field) }, (_, i) => i + 1)
})
const hoverStar = ref(0)

/* 檔案 */
const limit = computed(() => fileLimit(props.field))
const ACCEPT = { image: 'image/png,image/jpeg,image/gif,image/webp', document: 'application/pdf', any: 'image/png,image/jpeg,image/gif,image/webp,application/pdf' }
const acceptAttr = computed(() => ACCEPT[limit.value.accept])
const acceptText = computed(() => ({ image: 'PNG、JPEG、GIF、WebP 圖片', document: 'PDF', any: '圖片或 PDF' })[limit.value.accept])
const uploading = ref<{ name: string, error?: string }[]>([])
const dragging = ref(false)
const picker = ref<HTMLInputElement | null>(null)
const fileMeta = (id: string): FileMeta => ctx?.files[id] ?? { id, name: '已上傳的檔案', size: 0, mime: '' }
async function addFiles(input: FileList | File[] | null) {
  if (!input || !ctx) return
  const room = limit.value.count - list.value.length
  const files = [...input].slice(0, Math.max(0, room))
  if ([...input].length > room) uploading.value.push({ name: '', error: `最多 ${limit.value.count} 個檔案，多的沒有上傳` })
  for (const file of files) {
    const entry = reactive({ name: file.name, error: undefined as string | undefined })
    uploading.value.push(entry)
    if (file.size > limit.value.mb * 1024 * 1024) { entry.error = `超過 ${limit.value.mb} MB`; continue }
    try {
      const meta = await ctx.upload(props.field, file)
      props.answers[props.field.key] = [...list.value, meta.id]
      uploading.value.splice(uploading.value.indexOf(entry), 1)
    } catch (e) {
      entry.error = (e as { data?: { message?: string } }).data?.message ?? '上傳失敗，請再試一次'
    }
  }
  if (picker.value) picker.value.value = ''
}
function removeFile(id: string) {
  props.answers[props.field.key] = list.value.filter(x => x !== id)
}
const sizeText = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)
function dismiss(i: number) { uploading.value.splice(i, 1) }

const selectedOption = computed(() => props.field.options?.find(o => o.value === text.value))
const max = computed(() => fieldMax(props.field))
const length = computed(() => [...text.value].length)
const describedBy = computed(() => [props.field.help ? `${id.value}-help` : '', error.value ? `${id.value}-err` : ''].filter(Boolean).join(' ') || undefined)

/* 多行欄位依內容長高，作答區不用自己捲 */
const area = ref<HTMLTextAreaElement | null>(null)
function grow() {
  const el = area.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight + 2}px`
}
watch(text, () => nextTick(grow))
onMounted(grow)
</script>

<template>
  <div v-if="isBlockType" class="field gq-field gq-block" :class="`field--${field.type}`">
    <template v-if="field.type === 'heading'">
      <h3 class="block__heading">{{ field.label }}</h3>
      <p v-if="field.help" class="block__sub">{{ field.help }}</p>
    </template>
    <div v-else-if="field.type === 'note'" class="block__note">
      <p v-if="field.label" class="block__note-title">{{ field.label }}</p>
      <p class="block__note-text">{{ field.help }}</p>
    </div>
    <figure v-else-if="field.type === 'image' && field.image" class="block__figure">
      <img :src="`/api/assets/${field.image}`" :alt="field.alt ?? ''" loading="lazy" decoding="async">
      <figcaption v-if="field.label">{{ field.label }}</figcaption>
    </figure>
  </div>
  <div
    v-else
    class="field gq-field"
    :class="[`field--${field.type}`, { 'field--half': field.half, 'field--error': error || otherError, 'field--inline': inline }]"
    :data-error="error || otherError ? 'true' : undefined"
  >
    <fieldset v-if="field.type === 'scale' || field.type === 'rating'" class="field__set" :aria-describedby="describedBy">
      <legend class="field__label">
        {{ field.label }}<span v-if="field.required" class="req" aria-hidden="true">＊</span><span v-if="field.required" class="sr-only">（必填）</span>
      </legend>
      <p v-if="field.help" :id="`${id}-help`" class="field__help">{{ field.help }}</p>
      <div v-if="field.type === 'scale'" class="scale">
        <span v-if="field.minLabel" class="scale__end" aria-hidden="true">{{ field.minLabel }}</span>
        <div class="scale__row">
          <label v-for="n in steps" :key="n" class="scale__opt" :class="{ 'scale__opt--on': text === String(n) }">
            <input v-model="text" class="choice__input" type="radio" :name="id" :value="String(n)" :aria-invalid="error ? 'true' : undefined">
            <span class="scale__n">{{ n }}</span>
            <span v-if="n === steps[0] && field.minLabel" class="sr-only">（{{ field.minLabel }}）</span>
            <span v-if="n === steps[steps.length - 1] && field.maxLabel" class="sr-only">（{{ field.maxLabel }}）</span>
          </label>
        </div>
        <span v-if="field.maxLabel" class="scale__end scale__end--max" aria-hidden="true">{{ field.maxLabel }}</span>
      </div>
      <div v-else class="stars" @mouseleave="hoverStar = 0">
        <label
          v-for="n in steps"
          :key="n"
          class="star"
          :class="{ 'star--on': Number(text) >= n, 'star--hover': hoverStar >= n }"
          @mouseenter="hoverStar = n"
        >
          <input v-model="text" class="choice__input" type="radio" :name="id" :value="String(n)" :aria-invalid="error ? 'true' : undefined">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.3L12 17.1l-5.7 3.1 1.2-6.3-4.7-4.4 6.4-.8z" /></svg>
          <span class="sr-only">{{ n }} 分</span>
        </label>
        <span class="stars__value" aria-hidden="true">{{ text ? `${text} / ${steps.length}` : '' }}</span>
      </div>
    </fieldset>

    <div v-else-if="field.type === 'file'" class="files">
      <p class="field__label" :id="`${id}-label`">
        {{ field.label }}<span v-if="field.required" class="req" aria-hidden="true">＊</span><span v-if="field.required" class="sr-only">（必填）</span>
      </p>
      <p v-if="field.help" :id="`${id}-help`" class="field__help">{{ field.help }}</p>
      <ul v-if="list.length" class="files__list">
        <li v-for="fid in list" :key="fid" class="files__item">
          <img v-if="fileMeta(fid).preview" :src="fileMeta(fid).preview" alt="" class="files__thumb">
          <span v-else class="files__thumb files__thumb--doc" aria-hidden="true">{{ fileMeta(fid).mime === 'application/pdf' ? 'PDF' : '檔' }}</span>
          <span class="files__name">{{ fileMeta(fid).name }}<small v-if="fileMeta(fid).size">{{ sizeText(fileMeta(fid).size) }}</small></span>
          <button type="button" class="btn btn--ghost btn--sm" :aria-label="`移除 ${fileMeta(fid).name}`" @click="removeFile(fid)">移除</button>
        </li>
      </ul>
      <ul v-if="uploading.length" class="files__list" aria-live="polite">
        <li v-for="(u, i) in uploading" :key="i" class="files__item" :class="{ 'files__item--bad': u.error }">
          <span v-if="!u.error" class="spinner" aria-hidden="true" />
          <span class="files__name">{{ u.name }}<small>{{ u.error ?? '上傳中…' }}</small></span>
          <button v-if="u.error" type="button" class="btn btn--ghost btn--sm" @click="dismiss(i)">知道了</button>
        </li>
      </ul>
      <label
        v-if="list.length < limit.count"
        class="drop"
        :class="{ 'drop--over': dragging, 'drop--off': !ctx?.canUpload.value }"
        @dragover.prevent="dragging = true"
        @dragleave="dragging = false"
        @drop.prevent="dragging = false; addFiles($event.dataTransfer?.files ?? null)"
      >
        <input
          :id="id"
          ref="picker"
          class="drop__input"
          type="file"
          :accept="acceptAttr"
          :multiple="limit.count - list.length > 1"
          :disabled="!ctx?.canUpload.value"
          :aria-describedby="describedBy"
          :aria-labelledby="`${id}-label`"
          :aria-invalid="error ? 'true' : undefined"
          @change="addFiles(($event.target as HTMLInputElement).files)"
        >
        <span class="drop__main">{{ ctx?.canUpload.value ? '選擇檔案或拖到這裡' : '預覽時不能上傳' }}</span>
        <small class="drop__hint">{{ acceptText }}，每個 {{ limit.mb }} MB 以內，最多 {{ limit.count }} 個</small>
      </label>
    </div>

    <fieldset v-else-if="field.type === 'radio' || field.type === 'checkbox'" class="field__set" :aria-describedby="describedBy">
      <legend class="field__label">
        {{ field.label }}<span v-if="field.required" class="req" aria-hidden="true">＊</span><span v-if="field.required" class="sr-only">（必填）</span>
      </legend>
      <p v-if="field.help" :id="`${id}-help`" class="field__help">{{ field.help }}</p>
      <div class="choices">
        <label
          v-for="(option, i) in field.options"
          :key="option.value"
          class="choice"
          :class="{ 'choice--on': field.type === 'radio' ? text === option.value : list.includes(option.value) }"
        >
          <input
            v-if="field.type === 'radio'"
            v-model="text"
            class="choice__input"
            type="radio"
            :name="id"
            :value="option.value"
            :aria-invalid="error ? 'true' : undefined"
          >
          <input
            v-else
            class="choice__input"
            type="checkbox"
            :checked="list.includes(option.value)"
            :aria-invalid="error ? 'true' : undefined"
            @change="toggle(option.value)"
          >
          <span v-if="exam" class="choice__box" aria-hidden="true">（　）</span>
          <span v-else class="choice__dot" :class="field.type === 'checkbox' ? 'choice__dot--sq' : ''" aria-hidden="true" />
          <RedCircle v-if="exam && (field.type === 'radio' ? text === option.value : list.includes(option.value))" :seed="i" tight>
            <span class="choice__text">{{ option.label }}</span>
          </RedCircle>
          <span v-else class="choice__text">{{ option.label }}</span>
        </label>
      </div>
    </fieldset>

    <template v-else>
      <label class="field__label" :for="id">
        {{ field.label }}<span v-if="field.required" class="req" aria-hidden="true">＊</span><span v-if="field.required" class="sr-only">（必填）</span>
      </label>
      <p v-if="field.help" :id="`${id}-help`" class="field__help">{{ field.help }}</p>

      <input
        v-if="field.type === 'text'"
        :id="id"
        v-model="text"
        class="line"
        type="text"
        :placeholder="field.placeholder"
        :maxlength="max + 50"
        :required="field.required"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="describedBy"
        autocomplete="off"
      >

      <div v-else-if="field.type === 'number'" class="unit">
        <input
          :id="id"
          v-model="text"
          class="line unit__input"
          type="text"
          inputmode="decimal"
          :placeholder="field.placeholder"
          :required="field.required"
          :aria-invalid="error ? 'true' : undefined"
          :aria-describedby="describedBy"
          autocomplete="off"
        >
        <span v-if="field.unit" class="unit__suffix">{{ field.unit }}</span>
      </div>

      <input
        v-else-if="field.type === 'date'"
        :id="id"
        v-model="text"
        class="line line--date"
        type="date"
        :required="field.required"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="describedBy"
      >

      <input
        v-else-if="field.type === 'email' || field.type === 'url'"
        :id="id"
        v-model="text"
        class="line"
        :type="field.type"
        :inputmode="field.type"
        :autocomplete="field.type === 'email' ? 'email' : 'url'"
        :placeholder="field.placeholder ?? (field.type === 'url' ? 'https://' : '')"
        :required="field.required"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="describedBy"
        spellcheck="false"
        autocapitalize="off"
      >

      <div v-else-if="field.type === 'textarea'" class="box">
        <textarea
          :id="id"
          ref="area"
          v-model="text"
          class="box__area"
          rows="3"
          :placeholder="field.placeholder"
          :required="field.required"
          :aria-invalid="error ? 'true' : undefined"
          :aria-describedby="describedBy"
          @input="grow"
        />
        <span class="box__count" :class="{ 'box__count--over': length > max }" aria-live="polite">
          <template v-if="length > max * 0.8">{{ length }} / {{ max }}</template>
        </span>
      </div>

      <div v-else-if="field.type === 'select'" class="select">
        <select
          :id="id"
          v-model="text"
          class="select__el"
          :required="field.required"
          :aria-invalid="error ? 'true' : undefined"
          :aria-describedby="describedBy"
        >
          <option value="" disabled>請選擇</option>
          <option v-for="option in field.options" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
        <svg class="select__caret" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5 6 6.5l5-5" /></svg>
      </div>
    </template>

    <p v-if="error" :id="`${id}-err`" class="field__error" role="alert">{{ error }}</p>

    <div v-if="selectedOption?.other" class="field__other" :data-error="otherError ? 'true' : undefined">
      <label class="field__label field__label--sub" :for="`${id}-other`">
        {{ field.otherLabel || '請說明' }}<span class="req" aria-hidden="true">＊</span>
      </label>
      <input
        :id="`${id}-other`"
        v-model="other"
        class="line"
        type="text"
        :aria-invalid="otherError ? 'true' : undefined"
        autocomplete="off"
      >
      <p v-if="otherError" class="field__error" role="alert">{{ otherError }}</p>
    </div>
  </div>
</template>

<style scoped>
.field { grid-column: 1 / -1; min-width: 0; }
@media (min-width: 640px) { .field--half { grid-column: span 1; } }

.field__set { border: 0; margin: 0; padding: 0; min-width: 0; }
.field__label {
  display: block; padding: 0; margin-bottom: .35rem;
  font-weight: 700; font-size: .95rem; letter-spacing: .06em; color: var(--ink);
}
.field__label--sub { font-weight: 500; font-size: .88rem; color: var(--pencil); margin-top: .8rem; }
.req { color: var(--red); margin-left: .1em; font-weight: 900; }
.field__help { font-size: .86rem; color: var(--pencil); line-height: 1.6; margin: -.1rem 0 .55rem; max-width: 60ch; }
.field__error {
  margin-top: .35rem; color: var(--red); font-size: .88rem; font-weight: 700;
  display: flex; align-items: center; gap: .35em;
}
.field__error::before { content: '✗'; font-family: var(--serif); font-size: 1.05em; }

/* 單行：填空題的底線 */
.line {
  width: 100%; min-height: 46px; padding: .45rem .15rem .3rem;
  border: 0; border-bottom: 1.5px solid var(--ink); border-radius: 0;
  background: transparent; font-size: 1.05rem;
  transition: border-color .15s, background .15s;
}
.line::placeholder, .box__area::placeholder { color: var(--pencil); opacity: .55; }
.line:focus-visible { box-shadow: none; border-bottom-color: var(--red); background: var(--red-wash); border-radius: 3px 3px 0 0; outline: 2px solid transparent; }
.field--error .line, .field__other[data-error] .line { border-bottom-color: var(--red); text-decoration: none; }

/* 多行：作答框，淡淡的格線讓長文字有地方落腳 */
.box { position: relative; }
.box__area {
  display: block; width: 100%; min-height: 6.4em; resize: vertical;
  padding: .5rem .8rem; border: 1.5px solid var(--ink); border-radius: 2px;
  font-size: 1rem; line-height: 2em;
  background:
    repeating-linear-gradient(to bottom, transparent 0, transparent calc(2em - 1px), var(--rule-soft) calc(2em - 1px), var(--rule-soft) 2em) 0 .5rem / 100% calc(100% - 1rem) no-repeat,
    var(--field);
  transition: border-color .15s;
}
.box__area:focus-visible { border-color: var(--red); box-shadow: 0 0 0 3px var(--red-wash); border-radius: 2px; }
.field--error .box__area { border-color: var(--red); box-shadow: 0 0 0 3px var(--red-wash); }
.box__count { position: absolute; right: .6rem; bottom: .25rem; font-size: .78rem; color: var(--pencil); font-variant-numeric: tabular-nums; }
.box__count--over { color: var(--red); font-weight: 700; }

/* 下拉 */
.select { position: relative; }
.select__el {
  appearance: none; width: 100%; min-height: 46px; padding: .4rem 2rem .3rem .15rem;
  border: 0; border-bottom: 1.5px solid var(--ink); border-radius: 0;
  background: transparent; font-size: 1.05rem; cursor: pointer;
}
.select__el option { background: var(--paper); color: var(--ink); }
.select__el:focus-visible { box-shadow: none; border-bottom-color: var(--red); background: var(--red-wash); outline: 2px solid transparent; }
.field--error .select__el { border-bottom-color: var(--red); }
.select__caret { position: absolute; right: .4rem; top: 50%; width: 12px; height: 8px; transform: translateY(-50%); pointer-events: none; }
.select__caret path { fill: none; stroke: var(--ink); stroke-width: 1.6; }

/* 選項：被紅筆圈起來的就是選中的 */
.choices { display: flex; flex-wrap: wrap; gap: .25rem .4rem; margin-top: .1rem; }
.choice {
  position: relative; display: inline-flex; align-items: center;
  min-height: 44px; padding: 0 .85rem; border-radius: 999px; cursor: pointer;
  transition: background .15s;
}
.choice:hover { background: var(--red-wash); }
.choice__input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
.choice__text { font-size: 1rem; }
.choice__box { font-family: var(--serif); color: var(--pencil); margin-right: .1em; letter-spacing: -.1em; }
.choice--on .choice__text { color: var(--red); font-weight: 700; }
.choice:has(.choice__input:focus-visible) { box-shadow: var(--focus); }
.field--error .choices { background: linear-gradient(var(--red-wash), var(--red-wash)); border-radius: 6px; }

/* 頁首姓名格 */
.field--inline .field__label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.field--inline .line { min-height: 40px; font-family: var(--serif); font-weight: 700; font-size: 1.15rem; padding-top: .2rem; }
.field--inline .field__error { font-size: .8rem; }

.field__other { margin-top: .2rem; }

/* 非黃卷主題的選項：圓點與方塊 */
.choice__dot { width: 1.05em; height: 1.05em; margin-right: .55em; border: 1.5px solid var(--pencil); border-radius: 50%; flex: none; transition: border-color .15s, box-shadow .15s, background .15s; }
.choice__dot--sq { border-radius: 4px; }
.choice--on .choice__dot { border-color: var(--red); background: var(--red); box-shadow: inset 0 0 0 3px var(--paper); }
.choice--on .choice__dot--sq { box-shadow: inset 0 0 0 2.5px var(--paper); }

/* 數字＋單位 */
.unit { display: flex; align-items: baseline; gap: .5rem; max-width: 18rem; }
.unit__input { font-variant-numeric: tabular-nums; }
.unit__suffix { color: var(--pencil); white-space: nowrap; }
.line--date { max-width: 14rem; }

/* 刻度 */
.scale { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; }
.scale__row { display: flex; gap: .35rem; flex-wrap: wrap; }
.scale__end { font-size: .85rem; color: var(--pencil); }
.scale__opt {
  position: relative; display: grid; place-items: center; width: 46px; height: 46px;
  border: 1.5px solid var(--rule); border-radius: var(--radius, 4px); cursor: pointer;
  font-weight: 700; font-variant-numeric: tabular-nums; transition: background .15s, border-color .15s, color .15s;
}
.scale__opt:hover { border-color: var(--red); background: var(--red-wash); }
.scale__opt--on { background: var(--red); border-color: var(--red); color: var(--on-red); }
.scale__opt:has(.choice__input:focus-visible) { box-shadow: var(--focus); }
@media (max-width: 480px) { .scale { flex-direction: column; align-items: stretch; } .scale__end--max { text-align: right; } .scale__opt { flex: 1; width: auto; min-width: 40px; } .scale__row { flex-wrap: nowrap; } }

/* 評分 */
.stars { display: flex; flex-wrap: wrap; align-items: center; gap: .1rem; }
.star { position: relative; width: 44px; height: 44px; display: grid; place-items: center; cursor: pointer; }
.star svg { width: 30px; height: 30px; }
.star path { fill: transparent; stroke: var(--pencil); stroke-width: 1.4; stroke-linejoin: round; transition: fill .12s, stroke .12s; }
.star--on path, .star--hover path { fill: var(--red); stroke: var(--red); }
.stars:hover .star--on:not(.star--hover) path { fill: var(--red-wash); }
.star:has(.choice__input:focus-visible) { box-shadow: var(--focus); border-radius: 50%; }
.stars__value { white-space: nowrap; flex: none; margin-left: .6rem; color: var(--pencil); font-variant-numeric: tabular-nums; font-size: .9rem; }

/* 上傳 */
.drop {
  position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .15rem;
  min-height: 96px; padding: 1rem; text-align: center; cursor: pointer;
  border: 1.5px dashed var(--rule); border-radius: var(--radius, 4px); background: var(--field);
  transition: border-color .15s, background .15s;
}
.drop:hover, .drop--over { border-color: var(--red); background: var(--red-wash); }
.drop--off { cursor: not-allowed; opacity: .6; }
.drop:has(.drop__input:focus-visible) { box-shadow: var(--focus); }
.drop__input { position: absolute; inset: 0; opacity: 0; cursor: inherit; }
.drop__main { font-weight: 700; }
.drop__hint { color: var(--pencil); font-size: .82rem; }
.field--error .drop { border-color: var(--red); }
.files__list { list-style: none; margin: 0 0 .6rem; padding: 0; display: grid; gap: .4rem; }
.files__item { display: flex; align-items: center; gap: .7rem; padding: .35rem .4rem; border: 1px solid var(--rule-soft); border-radius: var(--radius, 4px); background: var(--paper-hi); }
.files__item--bad { border-color: var(--red); }
.files__thumb { width: 48px; height: 48px; object-fit: cover; border-radius: 3px; flex: none; }
.files__thumb--doc { display: grid; place-items: center; background: var(--red-wash); color: var(--red); font-weight: 700; font-size: .78rem; }
.files__name { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: .92rem; display: flex; flex-direction: column; line-height: 1.4; }
.files__name small { color: var(--pencil); }
.files__item--bad small { color: var(--red); font-weight: 700; }
.spinner { width: 1em; height: 1em; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: spin .7s linear infinite; flex: none; }
@keyframes spin { to { transform: rotate(360deg); } }

/* 版面區塊 */
.gq-block { grid-column: 1 / -1; }
.block__heading { font-size: 1.15rem; letter-spacing: .04em; padding-top: .4rem; }
.block__sub { color: var(--pencil); font-size: .92rem; margin-top: .2rem; }
.block__note { padding: .8rem 1rem; border-left: 3px solid var(--red); background: var(--red-wash); border-radius: 0 var(--radius, 2px) var(--radius, 2px) 0; }
.block__note-title { font-weight: 700; margin-bottom: .2rem; }
.block__note-text { white-space: pre-line; font-size: .95rem; line-height: 1.8; }
.block__figure { margin: 0; }
.block__figure img { display: block; max-width: 100%; height: auto; border-radius: var(--radius, 2px); }
.block__figure figcaption { margin-top: .4rem; font-size: .85rem; color: var(--pencil); }
</style>
