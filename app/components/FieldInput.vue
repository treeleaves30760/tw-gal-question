<script setup lang="ts">
import { fieldMax, otherKey, type Answers, type FormField } from '#shared/schema'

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
  <div
    class="field"
    :class="[`field--${field.type}`, { 'field--half': field.half, 'field--error': error || otherError, 'field--inline': inline }]"
    :data-error="error || otherError ? 'true' : undefined"
  >
    <fieldset v-if="field.type === 'radio' || field.type === 'checkbox'" class="field__set" :aria-describedby="describedBy">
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
          <span class="choice__box" aria-hidden="true">（　）</span>
          <RedCircle v-if="field.type === 'radio' ? text === option.value : list.includes(option.value)" :seed="i" tight>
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
.field--inline .field__label { display: none; }
.field--inline .line { min-height: 40px; font-family: var(--serif); font-weight: 700; font-size: 1.15rem; padding-top: .2rem; }
.field--inline .field__error { font-size: .8rem; }

.field__other { margin-top: .2rem; }
</style>
