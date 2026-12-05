<script setup lang="ts">
import {
  fill, groupVisible, inputFields, isBlankItem, itemTitle, visibleFields,
  type FormField, type FormGroup, type FormSchema
} from '#shared/schema'
import type { ThemeSpec } from '#shared/theme'
import {
  buildPayload, cardComplete, hasContent, initialState, nextCard, restoreState, toPlainText,
  type Card, type FormState
} from '~/utils/form-state'
import { FORM_CTX, type FileMeta } from '~/utils/form-ctx'

export interface PublicForm {
  slug: string
  title: string
  status: 'open' | 'closed'
  draft?: boolean
  preview?: boolean
  schema: FormSchema
  theme: ThemeSpec
  event: { slug: string, title: string }
}

const props = defineProps<{
  form: PublicForm
  /** 後台編輯器的即時預覽：不讀寫草稿、不能送出 */
  preview?: boolean
}>()
const schema = computed(() => props.form.schema)
const theme = computed(() => props.form.theme ?? { preset: 'minimal' as const })
const preset = computed(() => theme.value.preset)
const exam = computed(() => preset.value === 'exam')
const base = computed(() => `/api/p/${props.form.event.slug}/${props.form.slug}`)
const draftKey = computed(() => `gq-draft:v2:${props.form.event.slug}/${props.form.slug}`)
const scopeId = computed(() => `${props.form.event.slug}--${props.form.slug}`.replace(/[^a-z0-9-]/g, ''))

useThemeHead(() => theme.value, () => scopeId.value)

const labels = computed(() => schema.value.labels ?? {})
const state = reactive<FormState>(initialState(props.form.schema))
const errors = ref<Record<string, string>>({})
const attempted = ref(false)
const phase = ref<'edit' | 'sending' | 'done'>('edit')
const failure = ref<string | null>(null)
const result = ref<{ count: number, perGroup: Record<string, number>, preview?: boolean } | null>(null)
const savedAt = ref<Date | null>(null)
const restored = ref(false)
const honeypot = ref('')
const live = ref('')

// 預覽時 schema 會一直變，卡片結構要跟著重建
watch(() => props.preview && JSON.stringify(props.form.schema), () => {
  if (props.preview) Object.assign(state, initialState(props.form.schema))
})

/* ───────── 條件顯示 ───────── */
const respondentVisible = computed(() => visibleFields(schema.value.respondent, state.respondent))
const outer = computed(() => ({ answers: state.respondent, visible: respondentVisible.value }))
const shownGroups = computed(() => schema.value.groups.filter(g => groupVisible(g, state.respondent, respondentVisible.value)))
const mainGroups = computed(() => shownGroups.value.filter(g => !g.optional))
const extraGroups = computed(() => shownGroups.value.filter(g => g.optional))
const visibleIn = (group: FormGroup, card: Card) => visibleFields(group.fields, card.answers, outer.value)
const shownRespondent = computed(() => schema.value.respondent.filter(f => respondentVisible.value.has(f.key)))
/** 黃卷的姓名格：只有一個單行文字欄位時放進卷頭表格，否則當一般區塊 */
const inlineRespondent = computed(() => exam.value && schema.value.respondent.length === 1 && schema.value.respondent[0]!.type === 'text')
const sectionNumber = (i: number) => ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'][i] ?? String(i + 1)
const repeatable = (g: FormGroup) => g.max > 1

/* ───────── 上傳 ───────── */
const files = reactive<Record<string, FileMeta>>({})
const canUpload = computed(() => !props.preview && !props.form.draft && props.form.status === 'open')
async function upload(field: FormField, file: File): Promise<FileMeta> {
  const body = new FormData()
  body.append('file', file)
  const res = await $fetch<{ id: string, name: string, size: number, mime: string }>(`${base.value}/upload`, {
    method: 'POST', body, query: { field: field.key }
  })
  const meta: FileMeta = { ...res, preview: res.mime.startsWith('image/') ? URL.createObjectURL(file) : undefined }
  files[res.id] = meta
  return meta
}
provide(FORM_CTX, { preset, canUpload, files, upload })

/* ───────── 草稿 ───────── */
let saveTimer: ReturnType<typeof setTimeout> | undefined
onMounted(() => {
  if (props.preview) return
  try {
    const raw = localStorage.getItem(draftKey.value)
    if (raw) {
      const parsed = JSON.parse(raw)
      const next = restoreState(schema.value, parsed.state)
      if (next && hasContent(schema.value, next)) {
        Object.assign(state, next)
        for (const [id, m] of Object.entries((parsed.files ?? {}) as Record<string, FileMeta>)) files[id] = { ...m, preview: undefined }
        savedAt.value = parsed.savedAt ? new Date(parsed.savedAt) : null
        restored.value = true
      }
    }
  } catch { /* 草稿壞了就當沒有 */ }
  watch(state, () => {
    if (phase.value !== 'edit') return
    clearTimeout(saveTimer)
    saveTimer = setTimeout(saveDraft, 400)
    if (attempted.value) errors.value = buildPayload(schema.value, state).errors
  }, { deep: true })
})
function saveDraft() {
  try {
    if (!hasContent(schema.value, state)) { localStorage.removeItem(draftKey.value); savedAt.value = null; return }
    const now = new Date()
    const meta = Object.fromEntries(Object.entries(files).map(([id, m]) => [id, { id, name: m.name, size: m.size, mime: m.mime }]))
    localStorage.setItem(draftKey.value, JSON.stringify({ state, files: meta, savedAt: now.toISOString() }))
    savedAt.value = now
  } catch { /* 私密模式或容量滿了：草稿存不了，但表單照常可用 */ }
}
const savedLabel = computed(() => savedAt.value
  ? `草稿已存在這台裝置（${savedAt.value.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}）`
  : '草稿會自動存在這台裝置')

/* ───────── 卡片操作 ───────── */
const fresh = ref(new Set<string>())
async function addCard(group: FormGroup) {
  const list = state.groups[group.key]!
  if (list.length >= group.max) return
  const card = nextCard(group, list[list.length - 1])
  list.push(card)
  fresh.value.add(card.uid)
  live.value = `已新增${itemTitle(group, list.length - 1)}`
  await nextTick()
  const el = document.getElementById(`card-${card.uid}`)
  el?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
  // 焦點落在第一個沒有被沿用的作答欄位
  const firstOpen = inputFields(group.fields).find(f => !(group.carryOver ?? []).includes(f.key))
  const target = firstOpen ? el?.querySelector<HTMLElement>(`[id$="-${firstOpen.key}"], [name$="-${firstOpen.key}"]`) : null
  setTimeout(() => target?.focus({ preventScroll: true }), 350)
}

const undo = ref<{ group: FormGroup, card: Card, index: number, label: string } | null>(null)
let undoTimer: ReturnType<typeof setTimeout> | undefined
function removeCard(group: FormGroup, index: number) {
  const list = state.groups[group.key]!
  const [card] = list.splice(index, 1)
  if (!card) return
  if (list.length < group.min) list.push(nextCard(group, card))
  if (!isBlankItem(group, card.answers)) {
    undo.value = { group, card, index, label: itemTitle(group, index) }
    clearTimeout(undoTimer)
    undoTimer = setTimeout(() => { undo.value = null }, 8000)
  }
  live.value = `已刪除${itemTitle(group, index)}`
}
function restoreCard() {
  if (!undo.value) return
  const { group, card, index } = undo.value
  const list = state.groups[group.key]!
  // 刪掉後若自動補了一張空白卡，復原時把它換回來
  if (list.length === 1 && group.min === 1 && isBlankItem(group, list[0]!.answers)) list.splice(0, 1)
  list.splice(Math.min(index, list.length), 0, card)
  undo.value = null
  live.value = `已復原${itemTitle(group, index)}`
}

/* ───────── 統計 ───────── */
const counterGroup = computed(() => mainGroups.value.find(repeatable))
const completeCount = computed(() => {
  const g = counterGroup.value
  if (!g) return 0
  return (state.groups[g.key] ?? []).filter(c => cardComplete(g, c)).length
})
const filledCount = (g: FormGroup) => (state.groups[g.key] ?? []).filter(c => !isBlankItem(g, c.answers)).length
const summary = computed(() => shownGroups.value.filter(repeatable).map(g => [g, filledCount(g)] as const).filter(([, n]) => n).map(([g, n]) => `${n} 筆${g.title}`))
const submitLabel = computed(() => {
  const g = counterGroup.value
  const n = g ? filledCount(g) : 0
  if (labels.value.submit && (n > 0 || !labels.value.submit.includes('{n}'))) return fill(labels.value.submit, n)
  return '送出'
})
const counterLabel = computed(() => labels.value.counter ?? (exam.value ? '已出' : ''))
function cardState(group: FormGroup, card: Card): 'ok' | 'bad' | 'none' {
  if (attempted.value && Object.keys(errors.value).some(k => k.startsWith(`${group.key}.${card.uid}.`))) return 'bad'
  if (repeatable(group) && cardComplete(group, card)) return 'ok'
  return 'none'
}

/* ───────── 送出 ───────── */
async function focusFirstError() {
  await nextTick()
  const el = document.querySelector<HTMLElement>('[data-error="true"]')
  if (!el) return
  el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
  const input = el.querySelector<HTMLElement>('input:not([type=hidden]), textarea, select')
  setTimeout(() => input?.focus({ preventScroll: true }), 300)
}

async function submit() {
  if (phase.value === 'sending') return
  if (props.preview) { live.value = '預覽模式不會送出'; return }
  attempted.value = true
  failure.value = null
  const built = buildPayload(schema.value, state)
  errors.value = built.errors
  if (!built.ok) {
    const n = Object.keys(built.errors).length
    live.value = `還有 ${n} 個地方要補`
    await focusFirstError()
    return
  }
  phase.value = 'sending'
  try {
    const res = await $fetch<{ count: number, perGroup: Record<string, number>, preview?: boolean }>(`${base.value}/submit`, {
      method: 'POST',
      body: { ...built.payload, website: honeypot.value }
    })
    result.value = res
    phase.value = 'done'
    if (!res.preview) localStorage.removeItem(draftKey.value)
    savedAt.value = null
    window.scrollTo({ top: 0, behavior: 'auto' })
    await nextTick()
    document.getElementById('result-title')?.focus()
  } catch (err: unknown) {
    phase.value = 'edit'
    const e = err as { statusCode?: number, data?: { message?: string, data?: { errors?: Record<string, string> } } }
    if (e.statusCode === 422 && e.data?.data?.errors) {
      const local = buildPayload(schema.value, state).errors
      // 伺服器多擋下的（例如上傳的檔案過期）也標出來
      for (const [k, v] of Object.entries(e.data.data.errors)) {
        const [scope, index, ...rest] = k.split('.')
        const uid = scope && index && /^\d+$/.test(index) ? (state.groups[scope] ?? []).filter(c => {
          const g = schema.value.groups.find(x => x.key === scope)
          return g && (g.min > 0 || !isBlankItem(g, c.answers))
        })[Number(index)]?.uid : undefined
        local[uid ? [scope, uid, ...rest].join('.') : k] = v
      }
      errors.value = local
      failure.value = '有欄位沒通過檢查，已經幫你標出來了。'
      await focusFirstError()
      return
    }
    failure.value = e.data?.message
      ? `沒有送出：${e.data.message}`
      : '沒有送出：連不上伺服器。內容還在，可以再試一次，或先複製成文字貼給主辦。'
    await nextTick()
    document.getElementById('failure')?.focus()
  }
}

function again() {
  const keep = { ...state.respondent }
  Object.assign(state, initialState(schema.value))
  state.respondent = keep
  attempted.value = false
  errors.value = {}
  result.value = null
  phase.value = 'edit'
  restored.value = false
  window.scrollTo({ top: 0 })
}

const copied = ref<'idle' | 'ok' | 'manual'>('idle')
const plain = computed(() => toPlainText(schema.value, state))
async function copyText() {
  try {
    await navigator.clipboard.writeText(plain.value)
    copied.value = 'ok'
  } catch {
    copied.value = 'manual'
  }
}

function discardDraft() {
  Object.assign(state, initialState(schema.value))
  localStorage.removeItem(draftKey.value)
  restored.value = false
  attempted.value = false
  errors.value = {}
}
</script>

<template>
  <div
    class="gq-theme"
    :data-preset="preset"
    :data-scheme="theme.scheme && theme.scheme !== 'auto' ? theme.scheme : undefined"
    :data-density="theme.density"
    :data-gq="scopeId"
    :data-preview="preview ? '' : undefined"
  >
    <p v-if="form.preview && !preview" class="gq-banner" role="status">
      {{ form.draft ? '草稿預覽：只有登入的主辦看得到這份表單，送出不會存檔。' : '預覽：活動還沒公開，只有登入的主辦看得到。' }}
    </p>
    <div class="desk">
      <main class="sheet gq-form paper-grain" :class="{ 'sheet--preview': preview, 'sheet--exam': exam }" :aria-busy="phase === 'sending'">
        <div v-if="exam" class="binding" aria-hidden="true">
          <span>裝</span><span>訂</span><span>線</span><span>內</span><span>請</span><span>勿</span><span>作</span><span>答</span>
        </div>

        <!-- ═════ 封面 ═════ -->
        <figure v-if="theme.cover" class="cover">
          <img :src="`/api/assets/${theme.cover}`" :alt="theme.coverAlt ?? ''" decoding="async" fetchpriority="high">
        </figure>

        <!-- ═════ 卷頭 ═════ -->
        <header class="head gq-head" :class="{ 'head--exam': exam }">
          <p v-if="schema.kicker" class="head__kicker gq-kicker">{{ schema.kicker }}</p>
          <h1 class="head__title">{{ schema.title }}</h1>

          <div v-if="exam" class="head__grid">
            <dl v-if="schema.meta.length" class="head__meta">
              <div v-for="m in schema.meta" :key="m.label" class="head__row">
                <dt>{{ m.label }}</dt>
                <dd>{{ m.value }}</dd>
              </div>
            </dl>
            <div v-if="inlineRespondent && phase !== 'done'" class="head__name">
              <span class="head__cell-label" aria-hidden="true">{{ schema.respondent[0]!.label }}</span>
              <FieldInput
                v-for="f in schema.respondent"
                :key="f.key"
                :field="f"
                :answers="state.respondent"
                path="respondent"
                :errors="errors"
                id-base="respondent"
                inline
              />
            </div>
            <div v-if="counterLabel && counterGroup" class="head__score" :aria-label="`${counterLabel} ${completeCount}`">
              <span class="head__cell-label">{{ counterLabel }}</span>
              <span class="head__score-num">
                <RedCircle v-if="completeCount > 0" :key="completeCount" :seed="completeCount">
                  <b>{{ completeCount }}</b>
                </RedCircle>
                <b v-else class="head__zero">0</b>
              </span>
            </div>
          </div>
          <dl v-else-if="schema.meta.length" class="meta">
            <div v-for="m in schema.meta" :key="m.label" class="meta__row">
              <dt>{{ m.label }}</dt>
              <dd>{{ m.value }}</dd>
            </div>
          </dl>

          <p v-if="schema.chips.length" class="head__scope">
            <span class="head__scope-label">{{ exam ? '範圍' : '' }}</span>
            <span class="head__scope-list">
              <span v-for="c in schema.chips" :key="c" class="head__scope-item">{{ c }}</span>
            </span>
          </p>
          <p v-if="schema.intro" class="head__intro">{{ schema.intro }}</p>
        </header>

        <!-- ═════ 截止 ═════ -->
        <section v-if="form.status !== 'open' && !preview" class="closed">
          <p class="closed__stamp">已截止</p>
          <p>這份表單已經截止收件，謝謝大家。</p>
          <NuxtLink :to="`/${form.event.slug}`" class="btn btn--sm closed__back">看看{{ form.event.title }}的其他表單</NuxtLink>
        </section>

        <!-- ═════ 交卷成功 ═════ -->
        <section v-else-if="phase === 'done' && result" class="done" aria-labelledby="result-title">
          <p class="done__grade" aria-hidden="true">
            <RedCircle v-if="exam" :seed="2"><span>{{ result.count }}</span></RedCircle>
            <svg v-else class="done__check" viewBox="0 0 64 64"><path d="M14 34l12 12 24-28" /></svg>
          </p>
          <h2 id="result-title" class="done__title" tabindex="-1">
            {{ labels.done ? fill(labels.done, result.count) : '已經送出，謝謝你！' }}
          </h2>
          <p v-if="result.preview" class="done__thanks">這是草稿預覽，內容通過檢查，但沒有存檔。</p>
          <ul v-if="summary.length || schema.groups.some(g => repeatable(g) && result!.perGroup[g.key])" class="done__list">
            <li v-for="g in schema.groups.filter(g => repeatable(g) && result!.perGroup[g.key])" :key="g.key">
              {{ g.title }}<b>{{ result.perGroup[g.key] }}</b>
            </li>
          </ul>
          <p v-if="schema.thanks" class="done__thanks">{{ schema.thanks }}</p>
          <div class="done__actions">
            <button type="button" class="btn btn--red" @click="again">{{ labels.again ?? '再填一份' }}</button>
            <NuxtLink :to="`/${form.event.slug}`" class="btn">回到{{ form.event.title }}</NuxtLink>
          </div>
        </section>

        <!-- ═════ 作答 ═════ -->
        <form v-else class="body" novalidate @submit.prevent="submit">
          <div v-if="restored" class="restored" role="status">
            <span>接著上次的草稿繼續寫。</span>
            <button type="button" class="btn btn--ghost btn--sm" @click="discardDraft">清空重來</button>
          </div>

          <section v-if="!inlineRespondent && schema.respondent.length" class="part gq-section" aria-labelledby="part-respondent">
            <h2 id="part-respondent" class="part__title gq-section-title">{{ labels.respondent ?? '關於你' }}</h2>
            <div class="card__fields gq-single gq-respondent">
              <FieldInput
                v-for="f in shownRespondent"
                :key="f.key"
                :field="f"
                :answers="state.respondent"
                path="respondent"
                :errors="errors"
                id-base="respondent"
              />
            </div>
          </section>

          <section
            v-for="(group, gi) in mainGroups"
            :key="group.key"
            class="part gq-section"
            :data-group="group.key"
            :aria-labelledby="`part-${group.key}`"
          >
            <h2 :id="`part-${group.key}`" class="part__title gq-section-title">
              <span v-if="exam" class="part__no">{{ sectionNumber(gi) }}、</span>{{ group.title }}
            </h2>
            <p v-if="group.description" class="part__desc">{{ group.description }}</p>
            <p v-if="errors[group.key]" class="part__error" data-error="true">{{ errors[group.key] }}</p>

            <!-- 只有一筆的群組：直接是一個區塊 -->
            <div v-if="!repeatable(group)" class="card__fields gq-single">
              <template v-for="card in state.groups[group.key]" :key="card.uid">
                <FieldInput
                  v-for="f in group.fields.filter(f => visibleIn(group, card).has(f.key))"
                  :key="f.key"
                  :field="f"
                  :answers="card.answers"
                  :path="`${group.key}.${card.uid}`"
                  :errors="errors"
                  :id-base="card.uid"
                />
              </template>
            </div>

            <template v-else>
              <TransitionGroup name="card" tag="ol" class="cards">
                <li
                  v-for="(card, ci) in state.groups[group.key]"
                  :id="`card-${card.uid}`"
                  :key="card.uid"
                  class="card gq-card"
                  :class="`card--${cardState(group, card)}`"
                >
                  <span v-if="exam" class="card__mark" aria-hidden="true">
                    <template v-if="cardState(group, card) === 'ok'">✓</template>
                    <template v-else-if="cardState(group, card) === 'bad'">✗</template>
                  </span>
                  <div class="card__head">
                    <h3 class="card__title">
                      <template v-if="exam && group.itemLabel.includes('{n}')">
                        {{ group.itemLabel.split('{n}')[0] }}<RedCircle :draw="fresh.has(card.uid)" :seed="ci" tight><span class="card__num">{{ ci + 1 }}</span></RedCircle>{{ group.itemLabel.split('{n}')[1] }}
                      </template>
                      <template v-else>{{ itemTitle(group, ci) }}</template>
                    </h3>
                    <span v-if="!exam && cardState(group, card) === 'ok'" class="card__ok" aria-label="已填完整">✓</span>
                    <span v-if="cardState(group, card) === 'bad'" class="card__flag">還沒填完</span>
                    <button
                      type="button"
                      class="btn btn--ghost btn--sm card__del"
                      :aria-label="`刪除${itemTitle(group, ci)}`"
                      @click="removeCard(group, ci)"
                    >
                      {{ labels.remove ?? '刪除' }}
                    </button>
                  </div>
                  <div class="card__fields">
                    <FieldInput
                      v-for="f in group.fields.filter(f => visibleIn(group, card).has(f.key))"
                      :key="f.key"
                      :field="f"
                      :answers="card.answers"
                      :path="`${group.key}.${card.uid}`"
                      :errors="errors"
                      :id-base="card.uid"
                    />
                  </div>
                </li>
              </TransitionGroup>

              <button
                v-if="(state.groups[group.key]?.length ?? 0) < group.max"
                type="button"
                class="add"
                @click="addCard(group)"
              >
                <span class="add__plus" aria-hidden="true">＋</span>
                <span>{{ group.addLabel }}</span>
                <small v-if="group.carryOver?.length && state.groups[group.key]?.length" class="add__hint">會沿用上一筆的{{ group.carryOver.map(k => group.fields.find(f => f.key === k)?.label).filter(Boolean).join('、') }}</small>
              </button>
            </template>
          </section>

          <section v-if="extraGroups.length" class="part part--extra gq-section" aria-labelledby="part-extra">
            <h2 id="part-extra" class="part__title gq-section-title">
              <span class="part__no">{{ exam ? '附加題' : '選填' }}</span>{{ exam ? '選填' : '' }}
            </h2>
            <div v-for="group in extraGroups" :key="group.key" class="extra" :data-group="group.key">
              <h3 class="extra__title">{{ group.title }}</h3>
              <p v-if="group.description" class="part__desc">{{ group.description }}</p>
              <div v-if="!repeatable(group)" class="card__fields gq-single">
                <template v-for="card in state.groups[group.key]" :key="card.uid">
                  <FieldInput
                    v-for="f in group.fields.filter(f => visibleIn(group, card).has(f.key))"
                    :key="f.key"
                    :field="f"
                    :answers="card.answers"
                    :path="`${group.key}.${card.uid}`"
                    :errors="errors"
                    :id-base="card.uid"
                  />
                </template>
              </div>
              <template v-else>
                <TransitionGroup name="card" tag="ol" class="cards">
                  <li
                    v-for="(card, ci) in state.groups[group.key]"
                    :id="`card-${card.uid}`"
                    :key="card.uid"
                    class="card card--extra gq-card"
                    :class="`card--${cardState(group, card)}`"
                  >
                    <div class="card__head">
                      <h4 class="card__title card__title--sm">{{ itemTitle(group, ci) }}</h4>
                      <button
                        type="button"
                        class="btn btn--ghost btn--sm card__del"
                        :aria-label="`刪除${group.title}${itemTitle(group, ci)}`"
                        @click="removeCard(group, ci)"
                      >
                        {{ labels.remove ?? '刪除' }}
                      </button>
                    </div>
                    <div class="card__fields">
                      <FieldInput
                        v-for="f in group.fields.filter(f => visibleIn(group, card).has(f.key))"
                        :key="f.key"
                        :field="f"
                        :answers="card.answers"
                        :path="`${group.key}.${card.uid}`"
                        :errors="errors"
                        :id-base="card.uid"
                      />
                    </div>
                  </li>
                </TransitionGroup>
                <button
                  v-if="(state.groups[group.key]?.length ?? 0) < group.max"
                  type="button"
                  class="add add--quiet"
                  @click="addCard(group)"
                >
                  <span class="add__plus" aria-hidden="true">＋</span>
                  <span>{{ group.addLabel }}</span>
                </button>
              </template>
            </div>
          </section>

          <!-- 蜜罐：真人看不到也跳不到 -->
          <div class="hp" aria-hidden="true">
            <label>網站<input v-model="honeypot" type="text" name="website" tabindex="-1" autocomplete="off"></label>
          </div>

          <div v-if="failure" id="failure" class="failure" role="alert" tabindex="-1">
            <p class="failure__msg">{{ failure }}</p>
            <div class="failure__actions">
              <button type="submit" class="btn btn--red btn--sm">再試一次</button>
              <button type="button" class="btn btn--sm" @click="copyText">複製成文字</button>
              <span v-if="copied === 'ok'" class="failure__ok" role="status">已複製，可以直接貼給主辦</span>
            </div>
            <textarea v-if="copied === 'manual'" class="failure__text" readonly :value="plain" aria-label="整份內容的純文字" @focus="($event.target as HTMLTextAreaElement).select()" />
          </div>

          <div class="submit gq-submit">
            <div class="submit__info">
              <p v-if="counterGroup" class="submit__sum">
                <template v-if="summary.length">這次會送出 {{ summary.join('、') }}</template>
                <template v-else>還沒有填任何{{ counterGroup.title }}</template>
              </p>
              <p class="submit__draft">{{ preview ? '預覽中，不會存草稿' : savedLabel }}</p>
            </div>
            <button type="submit" class="btn btn--red submit__btn" :disabled="phase === 'sending'">
              <span v-if="phase === 'sending'" class="spinner" aria-hidden="true" />
              {{ phase === 'sending' ? '送出中…' : submitLabel }}
            </button>
          </div>
        </form>

        <footer v-if="!preview" class="foot">
          <NuxtLink :to="`/${form.event.slug}`" class="foot__link">{{ form.event.title }}</NuxtLink>
          <NuxtLink to="/admin" class="foot__link">主辦登入</NuxtLink>
        </footer>
      </main>
    </div>

    <Transition name="toast">
      <div v-if="undo" class="toast" role="status">
        <span>已刪除{{ undo.label }}</span>
        <button type="button" class="toast__btn" @click="restoreCard">復原</button>
      </div>
    </Transition>
    <p class="sr-only" aria-live="polite">{{ live }}</p>
  </div>
</template>

<style scoped>
.desk { padding: clamp(0px, 3vw, 40px) clamp(0px, 3vw, 32px) 64px; }
.desk:has(.sheet--preview) { padding: 0; }
.sheet--preview { box-shadow: none; }
.sheet--preview .submit { position: static; }

.sheet {
  --pad-l: clamp(18px, 6vw, 64px);
  --pad-r: clamp(18px, 6vw, 64px);
  position: relative;
  max-width: 880px; margin: 0 auto;
  padding: clamp(24px, 5vw, 56px) var(--pad-r) 0 var(--pad-l);
  background-color: var(--paper);
  box-shadow: var(--shadow);
}
.sheet--exam { --pad-l: clamp(18px, 8vw, 104px); --pad-r: clamp(18px, 6vw, 76px); max-width: 920px; }
@media (max-width: 720px) { .sheet { --pad-l: 18px; --pad-r: 18px; } }

.cover { margin: calc(-1 * clamp(24px, 5vw, 56px)) calc(-1 * var(--pad-r)) 28px calc(-1 * var(--pad-l)); }
.cover img { display: block; width: 100%; max-height: 360px; object-fit: cover; border-radius: inherit; }

/* 左側裝訂線：考卷的招牌，只在桌面寬度出現 */
.binding {
  position: absolute; left: clamp(20px, 3.2vw, 40px); top: 0; bottom: 0;
  display: flex; flex-direction: column; justify-content: space-around; align-items: center;
  padding: 18vh 0; border-right: 1.5px dashed var(--rule);
  width: 24px; color: var(--rule); font-family: var(--serif); font-size: .78rem; line-height: 1;
}
.binding span { background: var(--paper); padding: 6px 0; margin-right: -12px; width: 24px; text-align: center; }
@media (max-width: 720px) { .binding { display: none; } }

/* ═════ 卷頭 ═════ */
.head { padding-bottom: 28px; }
.head--exam { text-align: center; border-bottom: 3px double var(--ink); }
.head__kicker { font-family: var(--serif); font-weight: 700; letter-spacing: .3em; font-size: .95rem; color: var(--pencil); margin-bottom: .2rem; }
.head:not(.head--exam) .head__kicker { letter-spacing: .08em; margin-bottom: .4rem; }
.head__title {
  font-size: clamp(2rem, 7.4vw, 3.7rem); letter-spacing: .14em; margin: 0 -.14em 0 0;
  line-height: 1.2; font-weight: 900; overflow-wrap: anywhere;
  animation: ink-in .9s var(--ease) both;
}
.head:not(.head--exam) .head__title { letter-spacing: .03em; margin: 0; }
.gq-theme[data-preview] .head__title { animation: none; }
@keyframes ink-in { from { opacity: 0; filter: blur(3px); } to { opacity: 1; filter: blur(0); } }

.meta { margin: 18px 0 0; display: flex; flex-wrap: wrap; gap: .4rem 1.8rem; }
.meta__row { display: flex; gap: .6rem; }
.meta__row dt { color: var(--pencil); }
.meta__row dd { margin: 0; font-weight: 700; font-variant-numeric: tabular-nums; }

.head__grid {
  display: grid; grid-template-columns: 1fr auto; margin-top: 26px; text-align: left;
  border: 1.5px solid var(--ink);
}
.head__meta { margin: 0; grid-column: 1 / -1; display: grid; }
.head__row { display: grid; grid-template-columns: 6.2em 1fr; border-bottom: 1px solid var(--ink); }
.head__row dt, .head__row dd { margin: 0; padding: .55rem .8rem; }
.head__row dt { font-family: var(--serif); font-weight: 700; border-right: 1px solid var(--ink); letter-spacing: .06em; white-space: nowrap; background: var(--paper-hi); }
.head__row dd { font-variant-numeric: tabular-nums; }
.head__name { display: grid; grid-template-columns: 6.2em 1fr; align-items: center; border-right: 1px solid var(--ink); }
.head__name .head__cell-label { align-self: stretch; display: flex; align-items: center; padding: 0 .8rem; border-right: 1px solid var(--ink); background: var(--paper-hi); }
.head__name :deep(.field) { grid-column: auto; padding: .2rem .8rem .35rem; }
.head__cell-label { font-family: var(--serif); font-weight: 700; letter-spacing: .1em; }
.head__score { display: grid; grid-template-columns: 6.2em 1fr; align-items: center; min-height: 52px; }
@media (max-width: 719px) {
  .head__grid { grid-template-columns: 1fr; }
  .head__name { grid-column: 1 / -1; border-right: 0; border-bottom: 1px solid var(--ink); }
  .head__score-num { text-align: left; padding-left: 1rem; font-size: 1.6rem; }
  .head__row, .head__name, .head__score { grid-template-columns: 5.2em 1fr; }
}
.head__score .head__cell-label { padding: 0 .8rem; border-right: 1px solid var(--ink); align-self: stretch; display: flex; align-items: center; background: var(--paper-hi); }
.head__score-num { text-align: center; font-family: var(--serif); font-size: 1.9rem; color: var(--red); line-height: 1; }
.head__score-num b { font-weight: 900; font-variant-numeric: tabular-nums; }
.head__zero { color: var(--rule); }
@media (min-width: 720px) {
  .head__grid { grid-template-columns: 1fr 1fr auto; }
  .head__meta { grid-column: 1 / 3; grid-row: 1; border-right: 1px solid var(--ink); }
  .head__row:last-child { border-bottom: 1px solid var(--ink); }
  .head__name { grid-column: 1 / 3; grid-row: 2; }
  .head__score { grid-column: 3; grid-row: 1 / 3; grid-template-columns: 1fr; grid-template-rows: auto 1fr; min-width: 6.4rem; }
  .head__score .head__cell-label { border-right: 0; border-bottom: 1px solid var(--ink); justify-content: center; padding: .55rem .7rem; }
  .head__score-num { font-size: 2.6rem; display: grid; place-items: center; }
}

.head__scope { display: flex; gap: .8rem; margin-top: 18px; text-align: left; font-size: .95rem; }
.head__scope-label { font-family: var(--serif); font-weight: 900; white-space: nowrap; padding-top: .05em; }
.head__scope-label:empty { display: none; }
.head--exam .head__scope-label::after { content: '：'; }
.head__scope-list { display: flex; flex-wrap: wrap; gap: .1rem 0; }
.head__scope-item { white-space: nowrap; }
.head--exam .head__scope-item:not(:last-child)::after { content: '、'; color: var(--pencil); }
.head:not(.head--exam) .head__scope-list { gap: .4rem; }
.head:not(.head--exam) .head__scope-item { padding: .1rem .7rem; border: 1px solid var(--rule); border-radius: 999px; font-size: .85rem; }
.head__intro { margin-top: 14px; text-align: left; color: var(--pencil); font-size: .98rem; max-width: 62ch; line-height: 1.85; white-space: pre-line; }

/* ═════ 大題 ═════ */
.body { padding-top: 8px; }
.restored {
  display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap;
  margin-top: 22px; padding: .5rem .5rem .5rem 1rem; border-left: 3px solid var(--red); background: var(--red-wash); font-size: .92rem;
}
.part { padding-top: calc(40px * var(--gap, 1)); }
.part__title { font-size: clamp(1.35rem, 3.6vw, 1.7rem); letter-spacing: .08em; display: flex; align-items: baseline; gap: .1em; margin-bottom: 4px; }
.part__no { font-weight: 900; }
.part--extra .part__no { margin-right: .5em; padding: .05em .45em; border: 1.5px solid var(--ink); font-size: .85em; }
.part--extra .part__title { font-size: 1.35rem; }
.part__desc { color: var(--pencil); font-size: .93rem; margin-top: .35rem; max-width: 62ch; white-space: pre-line; }
.part__error { color: var(--red); font-weight: 700; margin-top: .5rem; }

.cards { list-style: none; margin: 18px 0 0; padding: 0; }
.card {
  position: relative; padding: calc(22px * var(--gap, 1)) 0 calc(30px * var(--gap, 1));
  border-top: 1px solid var(--rule);
}
.card:first-child { border-top: 0; }
.card__mark {
  position: absolute; left: calc(-1 * var(--pad-l) + clamp(52px, 6vw, 70px)); top: 16px;
  font-family: var(--serif); font-weight: 900; font-size: 2rem; color: var(--red); line-height: 1;
  transform: rotate(-8deg);
}
@media (max-width: 720px) { .card__mark { display: none; } }
.card--bad { box-shadow: inset 3px 0 0 var(--red); background-image: linear-gradient(90deg, var(--red-wash), transparent 60%); }
.sheet--exam .card--bad { margin-inline: -12px; padding-inline: 12px; box-shadow: none; }
.card__head { display: flex; align-items: center; gap: .8rem; margin-bottom: 14px; }
.card__title { font-size: 1.2rem; font-weight: 900; letter-spacing: .06em; }
.sheet--exam .card__title { font-size: 1.3rem; letter-spacing: .1em; }
.card__title--sm { font-size: 1.08rem; font-family: var(--serif); }
.card__num { display: inline-block; min-width: 1.3em; text-align: center; color: var(--red); margin: 0 .2em; font-variant-numeric: tabular-nums; }
.card__ok { color: var(--red); font-weight: 900; }
.card__flag { color: var(--red); font-weight: 700; font-size: .85rem; border: 1.5px solid var(--red); padding: 0 .5em; border-radius: 3px; }
.sheet--exam .card__flag { transform: rotate(-3deg); }
.card__del { margin-left: auto; }
.card__fields { display: grid; grid-template-columns: 1fr; gap: calc(20px * var(--gap, 1)) 28px; }
@media (min-width: 640px) { .card__fields { grid-template-columns: 1fr 1fr; } }
.gq-single { margin-top: 18px; }

.card-enter-active { transition: opacity .35s var(--ease), transform .35s var(--ease); }
.card-leave-active { transition: opacity .2s, transform .2s; }
.card-enter-from { opacity: 0; transform: translateY(14px); }
.card-leave-to { opacity: 0; transform: translateX(-16px); }

.add {
  display: flex; align-items: center; justify-content: center; gap: .6rem; flex-wrap: wrap;
  width: 100%; min-height: 64px; margin-top: 6px; padding: .8rem 1rem;
  border: 1.5px dashed var(--ink); border-radius: var(--radius, 3px); background: transparent;
  font-family: var(--serif); font-weight: 700; font-size: 1.1rem; letter-spacing: .1em; cursor: pointer;
  transition: background .15s, border-color .15s, color .15s;
}
.add:hover { border-color: var(--red); color: var(--red); background: var(--red-wash); }
.add__plus { font-size: 1.2em; color: var(--red); }
.add__hint { font-family: var(--sans); font-weight: 400; font-size: .82rem; letter-spacing: .02em; color: var(--pencil); }
.add--quiet { min-height: 50px; font-size: 1rem; border-color: var(--rule); }

.extra { margin-top: 26px; padding-top: 4px; }
.extra + .extra { border-top: 1px solid var(--rule); padding-top: 22px; }
.extra__title { font-size: 1.12rem; letter-spacing: .08em; }
.card--extra { padding: 16px 0 22px; }

.hp { position: absolute; left: -9999px; width: 1px; height: 1px; overflow: hidden; }

/* ═════ 送出 ═════ */
.failure { margin-top: 32px; padding: 16px 18px; border: 2px solid var(--red); background: var(--red-wash); }
.failure:focus-visible { box-shadow: var(--focus); }
.failure__msg { color: var(--red); font-weight: 700; }
.failure__actions { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; margin-top: .7rem; }
.failure__ok { font-size: .9rem; color: var(--ok); font-weight: 700; }
.failure__text { width: 100%; min-height: 12rem; margin-top: .8rem; padding: .6rem; border: 1px solid var(--ink); background: var(--paper-hi); font-size: .85rem; }

.submit {
  position: sticky; bottom: 0; z-index: 5;
  display: flex; align-items: center; gap: 1rem; justify-content: space-between; flex-wrap: wrap;
  margin: 36px calc(-1 * var(--pad-r)) 0 calc(-1 * var(--pad-l));
  padding: 14px var(--pad-r) calc(14px + env(safe-area-inset-bottom)) var(--pad-l);
  background: color-mix(in srgb, var(--paper) 92%, transparent);
  backdrop-filter: blur(6px);
  border-top: 1px solid var(--rule);
}
.sheet--exam .submit { border-top: 3px double var(--ink); }
.submit__info { min-width: 0; flex: 1 1 14rem; }
.submit__sum { font-weight: 700; }
.submit__draft { font-size: .82rem; color: var(--pencil); }
.submit__btn { min-width: 10rem; min-height: 52px; font-size: 1.08rem; flex: 0 0 auto; }
@media (max-width: 480px) { .submit__btn { width: 100%; } }
.spinner { width: 1em; height: 1em; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: spin .7s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

/* ═════ 完成 ═════ */
.done { text-align: center; padding: 48px 0 56px; }
.done__grade { font-family: var(--serif); font-weight: 900; font-size: clamp(4.5rem, 16vw, 7rem); color: var(--red); line-height: 1; margin: 18px 0 26px; }
.done__grade :deep(.rc__svg path) { stroke-width: 3.2; }
.done__check { width: 96px; height: 96px; }
.done__check path { fill: none; stroke: var(--red); stroke-width: 5; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 60; stroke-dashoffset: 60; animation: draw .6s .1s var(--ease) forwards; }
@keyframes draw { to { stroke-dashoffset: 0; } }
.done__title { font-size: clamp(1.4rem, 4vw, 1.9rem); letter-spacing: .06em; outline: none; }
.done__list { list-style: none; padding: 0; margin: 18px auto 0; display: flex; justify-content: center; gap: .4rem 1.6rem; flex-wrap: wrap; }
.done__list b { color: var(--red); margin-left: .4em; font-family: var(--serif); font-size: 1.2em; }
.done__thanks { color: var(--pencil); max-width: 34em; margin: 18px auto 0; white-space: pre-line; }
.done__actions { display: flex; gap: .6rem; justify-content: center; flex-wrap: wrap; margin-top: 28px; }

.closed { text-align: center; padding: 56px 0 64px; }
.closed__stamp {
  display: inline-block; font-family: var(--serif); font-weight: 900; font-size: 2rem; letter-spacing: .3em;
  color: var(--red); border: 3px solid var(--red); padding: .1em .4em .1em .7em; transform: rotate(-6deg); margin-bottom: 1.2rem;
}
.closed__back { margin-top: 1.4rem; }

.foot { display: flex; justify-content: space-between; gap: 1rem; padding: 22px 0 26px; font-size: .82rem; color: var(--pencil); }
.foot__link { color: var(--pencil); min-height: 44px; display: inline-flex; align-items: center; margin: -12px 0; }

.toast {
  position: fixed; left: 50%; bottom: calc(96px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 20;
  display: flex; align-items: center; gap: 1rem; padding: .5rem .6rem .5rem 1.1rem;
  background: var(--ink); color: var(--paper); border-radius: 4px; box-shadow: 0 10px 30px rgba(0,0,0,.3);
  max-width: calc(100vw - 32px);
}
.toast__btn { min-height: 40px; padding: 0 .9rem; border: 1.5px solid var(--paper); background: transparent; color: var(--paper); font-weight: 700; border-radius: 3px; cursor: pointer; }
.toast__btn:hover { background: var(--paper); color: var(--ink); }
.toast-enter-active, .toast-leave-active { transition: opacity .2s, transform .2s var(--ease); }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translate(-50%, 10px); }
</style>
