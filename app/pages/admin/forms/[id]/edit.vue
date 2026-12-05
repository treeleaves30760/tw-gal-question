<script setup lang="ts">
import { checkSchema, isBlock, newKey, type FormField, type FormGroup, type FormSchema } from '#shared/schema'
import { mergeTheme, type Issue, type ThemeSpec } from '#shared/theme'
import type { ConditionSource } from '~/components/ConditionEditor.vue'

definePageMeta({ middleware: 'admin' })
const route = useRoute()
const formId = Number(route.params.id)

interface FormRow {
  id: number, slug: string, title: string, schema: FormSchema, status: 'draft' | 'open' | 'closed', closesAt: string | null, accepting: boolean
  event: { id: number, slug: string, title: string, theme: ThemeSpec, status: string }
}
const { data: form, error } = await useFetch<FormRow>(`/api/admin/forms/${formId}`)

/** datetime-local 用本地時間字串 */
const toLocal = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

const schema = ref<FormSchema>(structuredClone(toRaw(form.value?.schema)) as FormSchema)
schema.value.labels ??= {}
const slug = ref(form.value?.slug ?? '')
const status = ref(form.value?.status ?? 'draft')
const closesAt = ref(toLocal(form.value?.closesAt ?? null))
const snapshot = () => JSON.stringify({ s: schema.value, slug: slug.value, status: status.value, c: closesAt.value })
const saved = ref(snapshot())
const dirty = computed(() => snapshot() !== saved.value)
const message = ref('')
const problem = ref('')
const busy = ref(false)
useHead(() => ({ title: `編輯「${schema.value?.title ?? ''}」｜Gal同好會後台` }))

// 標籤清單用自己的文字狀態：若直接綁到 chips，按 Enter 產生的空行會立刻被濾掉，根本換不了行
const chipsText = ref(schema.value.chips.join('\n'))
watch(chipsText, (v) => { schema.value.chips = v.split('\n').map(s => s.trim()).filter(Boolean) })

/* ───────── 即時檢查 ───────── */
const check = computed(() => checkSchema(schema.value))
const issuesAt = (prefix: string) => check.value.errors.filter(e => e.path === prefix || e.path.startsWith(`${prefix}.`)).map(e => e.message)
const otherErrors = computed(() => check.value.errors.filter(e => !/^(respondent\[|groups\[|theme)/.test(e.path)))
const groupErrors = (gi: number) => check.value.errors.filter(e => e.path.startsWith(`groups[${gi}]`) && !/\.fields\[\d+\]/.test(e.path))
const warnings = ref<Issue[]>([])

/* ───────── 條件可以引用的欄位 ───────── */
const label = (f: FormField) => f.label || f.key
function respondentSources(upTo?: number): ConditionSource[] {
  return schema.value.respondent.slice(0, upTo).filter(f => !isBlock(f)).map(f => ({ ref: upTo === undefined ? `respondent.${f.key}` : f.key, label: `${upTo === undefined ? '投稿人：' : ''}${label(f)}`, field: f }))
}
function groupSources(g: FormGroup, upTo: number): ConditionSource[] {
  return [...respondentSources(), ...g.fields.slice(0, upTo).filter(f => !isBlock(f)).map(f => ({ ref: f.key, label: label(f), field: f }))]
}

/* ───────── 外觀 ───────── */
const ownTheme = computed({
  get: () => Boolean(schema.value.theme),
  set: (on: boolean) => { schema.value.theme = on ? { ...(form.value?.event.theme ?? { preset: 'minimal' }) } : undefined }
})
const themeModel = computed({
  get: () => schema.value.theme ?? form.value!.event.theme,
  set: (t: ThemeSpec) => { schema.value.theme = t }
})

/* ───────── 結構操作 ───────── */
function newField(): FormField { return { key: newKey(), label: '新欄位', type: 'text' } }
function move<T>(list: T[], i: number, d: number) {
  const j = i + d
  if (j < 0 || j >= list.length) return
  const [x] = list.splice(i, 1)
  list.splice(j, 0, x!)
}
function addGroup(single: boolean) {
  schema.value.groups.push(single
    ? { key: newKey('g'), title: '新區塊', itemLabel: '回答', addLabel: '再加一份', min: 1, max: 1, fields: [{ key: newKey(), label: '內容', type: 'textarea', required: true }] }
    : { key: newKey('g'), title: '新區塊', itemLabel: '第 {n} 筆', addLabel: '再加一筆', min: 0, max: 10, fields: [{ key: newKey(), label: '內容', type: 'textarea', required: true }] })
}
function removeGroup(i: number) {
  const g = schema.value.groups[i]!
  if (!window.confirm(`刪除「${g.title}」區塊？已經收到的這一區回應不會消失，但試算表裡不再顯示。`)) return
  schema.value.groups.splice(i, 1)
}
function toggleCarry(g: FormGroup, key: string) {
  const set = new Set(g.carryOver ?? [])
  if (set.has(key)) set.delete(key)
  else set.add(key)
  g.carryOver = [...set]
}
function setRepeat(g: FormGroup, repeat: boolean) {
  if (repeat) { g.max = Math.max(g.max, 10); if (g.itemLabel === '回答') g.itemLabel = '第 {n} 筆' } else { g.max = 1; g.min = Math.min(g.min, 1) }
}
const LABEL_FIELDS = [
  ['submit', '送出按鈕', '送出 {n} 題'],
  ['done', '送出成功標題', '收到 {n} 筆，謝謝！'],
  ['again', '再填一次按鈕', '再填一份'],
  ['remove', '刪除卡片按鈕', '刪除'],
  ['counter', '黃卷計數格', '已出'],
  ['respondent', '投稿人區塊標題', '關於你']
] as const

/* ───────── 儲存 ───────── */
async function save() {
  problem.value = ''
  message.value = ''
  if (!check.value.ok) { problem.value = `還有 ${check.value.errors.length} 個問題要修正（標紅的地方）`; return }
  busy.value = true
  try {
    const res = await $fetch<FormRow & { warnings: Issue[] }>(`/api/admin/forms/${formId}`, {
      method: 'PUT',
      body: { schema: schema.value, slug: slug.value, status: status.value, closesAt: closesAt.value ? new Date(closesAt.value).toISOString() : null }
    })
    schema.value = res.schema
    schema.value.labels ??= {}
    chipsText.value = res.schema.chips.join('\n')
    slug.value = res.slug
    status.value = res.status
    closesAt.value = toLocal(res.closesAt)
    warnings.value = res.warnings
    saved.value = snapshot()
    message.value = status.value === 'open' ? '已儲存，表單頁馬上生效' : '已儲存'
  } catch (err) {
    problem.value = errorText(err)
  } finally {
    busy.value = false
  }
}

const confirmSlug = ref('')
async function destroy() {
  try {
    await $fetch(`/api/admin/forms/${formId}`, { method: 'DELETE', body: { confirm: confirmSlug.value } })
    await navigateTo(`/admin/events/${form.value?.event.id}`)
  } catch (err) { problem.value = errorText(err) }
}

onBeforeRouteLeave(() => {
  if (dirty.value && !window.confirm('還有修改沒有儲存，確定要離開？')) return false
})
onMounted(() => {
  const handler = (e: BeforeUnloadEvent) => { if (dirty.value) e.preventDefault() }
  window.addEventListener('beforeunload', handler)
  onBeforeUnmount(() => window.removeEventListener('beforeunload', handler))
})
const previewForm = computed(() => ({
  slug: slug.value || 'preview',
  title: schema.value.title,
  status: 'open' as const,
  schema: schema.value,
  theme: mergeTheme(form.value?.event.theme, schema.value.theme),
  event: { slug: form.value?.event.slug ?? '', title: form.value?.event.title ?? '' }
}))
const showPreview = ref(true)
</script>

<template>
  <AdminShell wide>
    <p v-if="error" class="err pad">{{ errorText(error, '讀不到這份表單') }}</p>
    <div v-else-if="form" class="ed" :class="{ 'ed--nopreview': !showPreview }">
      <div class="ed__pane">
        <div class="ed__top">
          <NuxtLink :to="`/admin/events/${form.event.id}`" class="btn btn--ghost btn--sm">← {{ form.event.title }}</NuxtLink>
          <NuxtLink :to="`/admin/forms/${formId}`" class="btn btn--ghost btn--sm">試算表</NuxtLink>
          <span class="ed__state" :class="{ 'ed__state--dirty': dirty, 'ed__state--bad': !check.ok }">
            {{ !check.ok ? `${check.errors.length} 個問題` : dirty ? '有未儲存的修改' : '已是最新' }}
          </span>
          <button type="button" class="btn btn--ghost btn--sm ed__toggle" @click="showPreview = !showPreview">{{ showPreview ? '隱藏預覽' : '顯示預覽' }}</button>
          <button type="button" class="btn btn--red btn--sm" :disabled="busy || !dirty" @click="save">{{ busy ? '儲存中…' : '儲存' }}</button>
        </div>
        <p v-if="problem" class="err" role="alert">{{ problem }}</p>
        <ul v-if="otherErrors.length" class="err-list"><li v-for="e in otherErrors" :key="e.path + e.message"><code>{{ e.path }}</code> {{ e.message }}</li></ul>
        <p v-if="message" class="ok" role="status">{{ message }}</p>
        <ul v-if="warnings.length" class="adm-warn"><li v-for="w in warnings" :key="w.path + w.message">{{ w.message }}</li></ul>

        <section class="sec">
          <h2>網址與收件</h2>
          <div class="two">
            <label>網址代號<input v-model="slug" autocapitalize="off" spellcheck="false"><small>/{{ form.event.slug }}/{{ slug }}</small></label>
            <label>狀態
              <select v-model="status">
                <option value="draft">草稿（只有主辦看得到）</option>
                <option value="open">收件中</option>
                <option value="closed">已關閉</option>
              </select>
            </label>
            <label>自動截止<input v-model="closesAt" type="datetime-local"><small>{{ closesAt ? '時間到就停止收件' : '不設定就一直收到手動關閉' }}</small></label>
          </div>
          <p v-if="form.event.status !== 'live'" class="hint">活動「{{ form.event.title }}」還沒公開，表單要等活動公開後別人才看得到。</p>
        </section>

        <section class="sec">
          <h2>表頭</h2>
          <label>標題<input v-model="schema.title" class="big"></label>
          <label>標題上方小字<input v-model="schema.kicker" placeholder="例：Galgame 評量卷・黃卷"></label>
          <label>說明<textarea v-model="schema.intro" rows="4" /></label>
          <div class="pairs">
            <span class="lbl">資訊列</span>
            <div v-for="(m, i) in schema.meta" :key="i" class="pair">
              <input v-model="m.label" :aria-label="`第 ${i + 1} 列名稱`" placeholder="名稱">
              <input v-model="m.value" :aria-label="`第 ${i + 1} 列內容`" placeholder="內容">
              <button type="button" class="ico" aria-label="刪除這一列" @click="schema.meta.splice(i, 1)">✕</button>
            </div>
            <button type="button" class="add-link" @click="schema.meta.push({ label: '', value: '' })">＋ 新增一列</button>
          </div>
          <label>標籤（一行一個）<textarea v-model="chipsText" rows="3" /><small>例如出題範圍；黃卷風格會顯示成「範圍：…」</small></label>
          <label>送出後的感謝文字<textarea v-model="schema.thanks" rows="2" /></label>
        </section>

        <section class="sec">
          <h2>外觀</h2>
          <label class="checkline"><input v-model="ownTheme" type="checkbox">這份表單用自己的外觀（不勾就跟活動一樣）</label>
          <ThemePanel v-if="ownTheme" v-model="themeModel" :event-id="form.event.id" id-base="form" />
          <p v-else class="hint">目前沿用活動「{{ form.event.title }}」的外觀，可以到活動頁修改。</p>
          <ul v-if="issuesAt('theme').length" class="err-list"><li v-for="m in issuesAt('theme')" :key="m">{{ m }}</li></ul>
        </section>

        <section class="sec">
          <h2>介面文字</h2>
          <p class="hint">留空就用預設。{n} 會換成數量。</p>
          <div class="two">
            <label v-for="[k, l, ph] in LABEL_FIELDS" :key="k">{{ l }}<input v-model="schema.labels![k]" maxlength="40" :placeholder="ph"></label>
          </div>
        </section>

        <section class="sec">
          <h2>投稿人欄位</h2>
          <p class="hint">每次送出只填一次，例如暱稱、聯絡方式。黃卷風格下，如果只有一個文字欄位，會放進卷頭的姓名格。</p>
          <ol class="fields">
            <FieldEditor
              v-for="(f, i) in schema.respondent"
              :key="f.key"
              :field="f"
              :index="i"
              :total="schema.respondent.length"
              :sources="respondentSources(i)"
              :issues="issuesAt(`respondent[${i}]`)"
              @move="d => move(schema.respondent, i, d)"
              @remove="schema.respondent.splice(i, 1)"
            />
          </ol>
          <button type="button" class="add-link" @click="schema.respondent.push(newField())">＋ 新增欄位</button>
        </section>

        <section v-for="(g, gi) in schema.groups" :key="g.key" class="sec sec--group">
          <div class="sec__head">
            <h2>區塊：{{ g.title || '未命名' }}</h2>
            <div>
              <button type="button" class="ico" :disabled="gi === 0" aria-label="區塊上移" @click="move(schema.groups, gi, -1)">↑</button>
              <button type="button" class="ico" :disabled="gi === schema.groups.length - 1" aria-label="區塊下移" @click="move(schema.groups, gi, 1)">↓</button>
              <button type="button" class="ico ico--del" aria-label="刪除區塊" @click="removeGroup(gi)">✕</button>
            </div>
          </div>
          <ul v-if="groupErrors(gi).length" class="err-list">
            <li v-for="e in groupErrors(gi)" :key="e.path + e.message">{{ e.message }}</li>
          </ul>
          <div class="two">
            <label>區塊標題<input v-model="g.title"><small>同時是試算表的分頁名稱</small></label>
            <label>形式
              <select :value="g.max > 1 ? 'repeat' : 'single'" @change="setRepeat(g, ($event.target as HTMLSelectElement).value === 'repeat')">
                <option value="single">填一次</option>
                <option value="repeat">可以新增多筆（像出題卡片）</option>
              </select>
            </label>
            <template v-if="g.max > 1">
              <label>卡片標題<input v-model="g.itemLabel"><small>{n} 會換成序號，例如「第 {n} 題」</small></label>
              <label>新增按鈕文字<input v-model="g.addLabel"></label>
              <div class="two two--tight">
                <label>最少<input v-model.number="g.min" type="number" min="0" max="60"></label>
                <label>最多<input v-model.number="g.max" type="number" min="2" max="60"></label>
              </div>
            </template>
            <label v-else class="checkline"><input type="checkbox" :checked="g.min === 0" @change="g.min = ($event.target as HTMLInputElement).checked ? 0 : 1">整個區塊可以不填</label>
          </div>
          <label>說明<textarea v-model="g.description" rows="2" /></label>
          <label class="checkline"><input v-model="g.optional" type="checkbox">放在最後的「選填」段落</label>
          <div v-if="g.max > 1 && g.fields.length > 1" class="carry">
            <span class="lbl">按「{{ g.addLabel }}」時沿用上一筆的</span>
            <label v-for="f in g.fields.filter(f => !isBlock(f))" :key="f.key" class="checkline"><input type="checkbox" :checked="g.carryOver?.includes(f.key)" @change="toggleCarry(g, f.key)">{{ f.label }}</label>
          </div>
          <div class="group-cond">
            <ConditionEditor v-model="g.showIf" :sources="respondentSources()" :id-base="g.title" />
          </div>
          <ol class="fields">
            <FieldEditor
              v-for="(f, i) in g.fields"
              :key="f.key"
              :field="f"
              :index="i"
              :total="g.fields.length"
              :sources="groupSources(g, i)"
              :issues="issuesAt(`groups[${gi}].fields[${i}]`)"
              @move="d => move(g.fields, i, d)"
              @remove="g.fields.splice(i, 1)"
            />
          </ol>
          <button type="button" class="add-link" @click="g.fields.push(newField())">＋ 新增欄位</button>
        </section>
        <div class="add-blocks">
          <button type="button" class="add-block" @click="addGroup(true)">＋ 新增區塊（填一次）</button>
          <button type="button" class="add-block" @click="addGroup(false)">＋ 新增區塊（可多筆）</button>
        </div>

        <section class="sec danger">
          <h2>刪除這份表單</h2>
          <p class="hint">所有回應與試算表會一起刪除，無法復原。請先匯出 Excel 備份。輸入網址代號「{{ form.slug }}」確認。</p>
          <div class="two">
            <input v-model="confirmSlug" aria-label="輸入網址代號確認刪除" :placeholder="form.slug">
            <button type="button" class="btn btn--sm" :disabled="confirmSlug !== form.slug" @click="destroy">永久刪除</button>
          </div>
        </section>
      </div>

      <div v-if="showPreview" class="ed__preview" aria-label="即時預覽">
        <p class="ed__preview-label">即時預覽（不會送出）</p>
        <FormView :form="previewForm" preview />
      </div>
    </div>
  </AdminShell>
</template>

<style scoped>
.pad { padding: 32px; }
.ed { display: grid; grid-template-columns: minmax(0, 580px) minmax(0, 1fr); height: calc(100dvh - 52px); }
.ed--nopreview { grid-template-columns: minmax(0, 760px); justify-content: center; }
@media (max-width: 1100px) { .ed { grid-template-columns: 1fr; height: auto; } .ed__preview { display: none; } .ed__toggle { display: none; } }
.ed__pane { overflow: auto; padding: 0 clamp(14px, 2.4vw, 28px) 80px; border-right: 1.5px solid var(--ink); }
.ed__top { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: .4rem; flex-wrap: wrap; padding: 12px 0; background: var(--paper); border-bottom: 1px solid var(--rule); }
.ed__state { font-size: .82rem; color: var(--pencil); margin-left: auto; }
.ed__state--dirty { color: var(--red); font-weight: 700; }
.ed__state--bad { color: var(--red); font-weight: 900; }
.ed__preview { overflow: auto; background: var(--desk); }
.ed__preview-label { font-size: .8rem; color: var(--pencil); text-align: center; padding: 8px 0; background: var(--paper); border-bottom: 1px solid var(--rule); }
.err { color: var(--red); font-weight: 700; margin-top: 12px; }
.err-list { color: var(--red); font-size: .86rem; font-weight: 700; margin: 8px 0 0; padding-left: 1.2rem; }
.err-list code { font-weight: 400; font-size: .8rem; color: var(--pencil); }
.ok { color: var(--ok); font-weight: 700; margin-top: 12px; }
.sec { display: flex; flex-direction: column; gap: .9rem; padding: 26px 0; border-bottom: 3px double var(--rule); }
.sec h2 { font-size: 1.2rem; letter-spacing: .06em; }
.sec__head { display: flex; justify-content: space-between; align-items: center; }
.sec > label:not(.checkline), .two > label:not(.checkline), .two .two > label { display: flex; flex-direction: column; gap: .3rem; font-weight: 700; font-size: .88rem; }
.sec > label > input, .sec > label > textarea, .two input:not([type=checkbox]), .two select, .sec > label > select, .pair input, .two > input { min-height: 40px; border: 1.5px solid var(--rule); border-radius: 3px; background: var(--paper-hi); padding: 0 .6rem; font-weight: 400; font-size: .95rem; }
.sec textarea { padding: .5rem .6rem; resize: vertical; line-height: 1.6; border: 1.5px solid var(--rule); border-radius: 3px; background: var(--paper-hi); font-weight: 400; }
.sec input:focus-visible, .sec textarea:focus-visible, .sec select:focus-visible { border-color: var(--red); box-shadow: 0 0 0 3px var(--red-wash); outline: none; }
.sec small { font-weight: 400; color: var(--pencil); font-size: .78rem; }
.big { font-family: var(--serif); font-size: 1.2rem !important; font-weight: 700 !important; }
.hint { color: var(--pencil); font-size: .86rem; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: .9rem 1rem; align-items: start; }
.two--tight { gap: .6rem; }
@media (max-width: 520px) { .two { grid-template-columns: 1fr; } }
.pairs { display: flex; flex-direction: column; gap: .4rem; }
.pair { display: grid; grid-template-columns: 7rem 1fr auto; gap: .4rem; }
.lbl { font-weight: 700; font-size: .88rem; }
.checkline { display: inline-flex; align-items: center; gap: .4rem; font-size: .9rem; min-height: 36px; cursor: pointer; margin-right: 1rem; }
.checkline input { width: 18px; height: 18px; accent-color: var(--red); }
.carry { display: flex; flex-wrap: wrap; align-items: center; gap: 0 .2rem; padding: .4rem .8rem; background: var(--red-wash); border-radius: 3px; }
.carry .lbl { width: 100%; padding-top: .3rem; }
.group-cond { padding: .4rem .8rem; border: 1px dashed var(--rule); border-radius: 3px; }
.fields { padding: 0; margin: 0; border-top: 1.5px solid var(--ink); }
.add-link { align-self: flex-start; min-height: 40px; border: 0; background: transparent; color: var(--red); font-weight: 700; cursor: pointer; padding: 0; }
.add-blocks { display: grid; grid-template-columns: 1fr 1fr; gap: .6rem; margin-top: 22px; }
.add-block { width: 100%; min-height: 56px; border: 1.5px dashed var(--ink); background: transparent; font-family: var(--serif); font-weight: 700; font-size: 1rem; cursor: pointer; }
.add-block:hover { border-color: var(--red); color: var(--red); background: var(--red-wash); }
.ico { width: 36px; height: 36px; border: 0; border-radius: 3px; background: transparent; cursor: pointer; color: var(--pencil); }
.ico:hover:not([disabled]) { background: var(--red-wash); color: var(--ink); }
.ico[disabled] { opacity: .3; }
.danger { border-bottom: 0; margin-top: 30px; }
.danger h2 { color: var(--red); }
</style>
