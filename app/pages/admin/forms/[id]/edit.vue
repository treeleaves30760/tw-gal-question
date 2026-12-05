<script setup lang="ts">
import { newKey, validateSchema, type FormField, type FormGroup, type FormSchema } from '#shared/schema'

definePageMeta({ middleware: 'admin' })
const route = useRoute()
const formId = Number(route.params.id)

interface FormRow { id: number, slug: string, title: string, schema: FormSchema, status: 'open' | 'closed', isDefault: boolean }
const { data: form, error } = await useFetch<FormRow>(`/api/admin/forms/${formId}`)
const schema = ref<FormSchema>(structuredClone(toRaw(form.value?.schema)) as FormSchema)
const slug = ref(form.value?.slug ?? '')
const status = ref(form.value?.status ?? 'closed')
const saved = ref(JSON.stringify({ s: schema.value, slug: slug.value, status: status.value }))
const dirty = computed(() => JSON.stringify({ s: schema.value, slug: slug.value, status: status.value }) !== saved.value)
const message = ref('')
const problem = ref('')
const busy = ref(false)
useHead(() => ({ title: `編輯「${schema.value?.title ?? ''}」｜題目徵集後台` }))

// 範圍清單用自己的文字狀態：若直接綁到 chips，按 Enter 產生的空行會立刻被濾掉，根本換不了行
const chipsText = ref(schema.value.chips.join('\n'))
watch(chipsText, (v) => { schema.value.chips = v.split('\n').map(s => s.trim()).filter(Boolean) })

function newField(): FormField { return { key: newKey(), label: '新欄位', type: 'text' } }
function move<T>(list: T[], i: number, d: number) {
  const j = i + d
  if (j < 0 || j >= list.length) return
  const [x] = list.splice(i, 1)
  list.splice(j, 0, x!)
}
function addGroup() {
  schema.value.groups.push({
    key: newKey('g'), title: '新區塊', itemLabel: '第 {n} 筆', addLabel: '再加一筆', min: 0, max: 10,
    optional: true, fields: [{ key: newKey(), label: '內容', type: 'textarea', required: true }]
  })
}
function removeGroup(i: number) {
  const g = schema.value.groups[i]!
  if (!window.confirm(`刪除「${g.title}」區塊？已經收到的這一區投稿不會消失，但試算表裡不再顯示。`)) return
  schema.value.groups.splice(i, 1)
}
function toggleCarry(g: FormGroup, key: string) {
  const set = new Set(g.carryOver ?? [])
  if (set.has(key)) set.delete(key)
  else set.add(key)
  g.carryOver = [...set]
}

async function save() {
  problem.value = ''
  message.value = ''
  const check = validateSchema(schema.value)
  if (!check.ok) { problem.value = check.error; return }
  busy.value = true
  try {
    const res = await $fetch<FormRow>(`/api/admin/forms/${formId}`, { method: 'PUT', body: { schema: schema.value, slug: slug.value, status: status.value } })
    schema.value = res.schema
    chipsText.value = res.schema.chips.join('\n')
    slug.value = res.slug
    status.value = res.status
    saved.value = JSON.stringify({ s: schema.value, slug: slug.value, status: status.value })
    message.value = '已儲存，投稿頁馬上生效'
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
    await navigateTo('/admin')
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
const previewForm = computed(() => ({ slug: slug.value, title: schema.value.title, status: 'open' as const, schema: schema.value }))
const showPreview = ref(true)
</script>

<template>
  <AdminShell wide>
    <p v-if="error" class="err pad">{{ errorText(error, '讀不到這份表單') }}</p>
    <div v-else-if="form" class="ed" :class="{ 'ed--nopreview': !showPreview }">
      <div class="ed__pane">
        <div class="ed__top">
          <NuxtLink :to="`/admin/forms/${formId}`" class="btn btn--ghost btn--sm">← 試算表</NuxtLink>
          <span class="ed__state" :class="{ 'ed__state--dirty': dirty }">{{ dirty ? '有未儲存的修改' : '已是最新' }}</span>
          <button type="button" class="btn btn--ghost btn--sm ed__toggle" @click="showPreview = !showPreview">{{ showPreview ? '隱藏預覽' : '顯示預覽' }}</button>
          <button type="button" class="btn btn--red btn--sm" :disabled="busy || !dirty" @click="save">{{ busy ? '儲存中…' : '儲存' }}</button>
        </div>
        <p v-if="problem" class="err" role="alert">{{ problem }}</p>
        <p v-if="message" class="ok" role="status">{{ message }}</p>

        <section class="sec">
          <h2>卷頭</h2>
          <label>標題<input v-model="schema.title" class="big"></label>
          <label>標題上方小字<input v-model="schema.kicker" placeholder="例：Galgame 評量卷・黃卷"></label>
          <label>說明<textarea v-model="schema.intro" rows="4" /></label>
          <div class="pairs">
            <span class="lbl">卷頭表格</span>
            <div v-for="(m, i) in schema.meta" :key="i" class="pair">
              <input v-model="m.label" :aria-label="`第 ${i + 1} 列名稱`" placeholder="名稱">
              <input v-model="m.value" :aria-label="`第 ${i + 1} 列內容`" placeholder="內容">
              <button type="button" class="ico" aria-label="刪除這一列" @click="schema.meta.splice(i, 1)">✕</button>
            </div>
            <button type="button" class="add-link" @click="schema.meta.push({ label: '', value: '' })">＋ 新增一列</button>
          </div>
          <label>範圍（一行一個）<textarea v-model="chipsText" rows="4" /></label>
          <label>送出後的感謝文字<textarea v-model="schema.thanks" rows="2" /></label>
        </section>

        <section class="sec">
          <h2>網址與收件</h2>
          <div class="two">
            <label>網址代號<input v-model="slug" autocapitalize="off" spellcheck="false"><small>投稿網址是 /f/{{ slug }}{{ form.isDefault ? '（這份也是首頁）' : '' }}</small></label>
            <label>收件狀態
              <select v-model="status"><option value="open">收件中</option><option value="closed">已關閉</option></select>
            </label>
          </div>
        </section>

        <section class="sec">
          <h2>投稿人欄位</h2>
          <p class="hint">每次投稿只填一次，例如暱稱、聯絡方式。第一個欄位會放在卷頭的姓名格。</p>
          <ol class="fields">
            <FieldEditor
              v-for="(f, i) in schema.respondent"
              :key="f.key"
              :field="f"
              :index="i"
              :total="schema.respondent.length"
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
          <div class="two">
            <label>區塊標題<input v-model="g.title"><small>同時是試算表的分頁名稱</small></label>
            <label>卡片標題<input v-model="g.itemLabel"><small>{n} 會換成序號，例如「第 {n} 題」</small></label>
            <label>新增按鈕文字<input v-model="g.addLabel"></label>
            <div class="two two--tight">
              <label>最少<input v-model.number="g.min" type="number" min="0" max="60"></label>
              <label>最多<input v-model.number="g.max" type="number" min="1" max="60"></label>
            </div>
          </div>
          <label>說明<textarea v-model="g.description" rows="2" /></label>
          <label class="checkline"><input v-model="g.optional" type="checkbox">放在「附加題（選填）」</label>
          <div v-if="g.fields.length > 1" class="carry">
            <span class="lbl">按「{{ g.addLabel }}」時沿用上一張的</span>
            <label v-for="f in g.fields" :key="f.key" class="checkline"><input type="checkbox" :checked="g.carryOver?.includes(f.key)" @change="toggleCarry(g, f.key)">{{ f.label }}</label>
          </div>
          <ol class="fields">
            <FieldEditor
              v-for="(f, i) in g.fields"
              :key="f.key"
              :field="f"
              :index="i"
              :total="g.fields.length"
              @move="d => move(g.fields, i, d)"
              @remove="g.fields.splice(i, 1)"
            />
          </ol>
          <button type="button" class="add-link" @click="g.fields.push(newField())">＋ 新增欄位</button>
        </section>
        <button type="button" class="add-block" @click="addGroup">＋ 新增區塊</button>

        <section class="sec danger">
          <h2>刪除這份表單</h2>
          <p class="hint">所有投稿與試算表會一起刪除，無法復原。請先匯出 Excel 備份。輸入網址代號「{{ form.slug }}」確認。</p>
          <div class="two">
            <input v-model="confirmSlug" aria-label="輸入網址代號確認刪除" :placeholder="form.slug">
            <button type="button" class="btn btn--sm" :disabled="confirmSlug !== form.slug || form.isDefault" @click="destroy">永久刪除</button>
          </div>
          <p v-if="form.isDefault" class="hint">這份是首頁表單，要先把別份設為首頁才能刪除。</p>
        </section>
      </div>

      <div v-if="showPreview" class="ed__preview" aria-label="即時預覽">
        <p class="ed__preview-label">即時預覽（不會送出）</p>
        <ExamForm :form="previewForm" preview />
      </div>
    </div>
  </AdminShell>
</template>

<style scoped>
.pad { padding: 32px; }
.ed { display: grid; grid-template-columns: minmax(0, 560px) minmax(0, 1fr); height: calc(100dvh - 52px); }
.ed--nopreview { grid-template-columns: minmax(0, 760px); justify-content: center; }
@media (max-width: 1100px) { .ed { grid-template-columns: 1fr; height: auto; } .ed__preview { display: none; } .ed__toggle { display: none; } }
.ed__pane { overflow: auto; padding: 0 clamp(14px, 2.4vw, 28px) 80px; border-right: 1.5px solid var(--ink); }
.ed__top { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: .5rem; padding: 12px 0; background: var(--paper); border-bottom: 1px solid var(--rule); }
.ed__state { font-size: .82rem; color: var(--pencil); margin-left: auto; }
.ed__state--dirty { color: var(--red); font-weight: 700; }
.ed__preview { overflow: auto; background: var(--desk); padding: 24px; }
.ed__preview-label { font-size: .8rem; color: var(--pencil); text-align: center; margin-bottom: 10px; }
.err { color: var(--red); font-weight: 700; margin-top: 12px; }
.ok { color: var(--ok); font-weight: 700; margin-top: 12px; }
.sec { display: flex; flex-direction: column; gap: .9rem; padding: 26px 0; border-bottom: 3px double var(--rule); }
.sec h2 { font-size: 1.2rem; letter-spacing: .06em; }
.sec__head { display: flex; justify-content: space-between; align-items: center; }
.sec label:not(.checkline) { display: flex; flex-direction: column; gap: .3rem; font-weight: 700; font-size: .88rem; }
.sec input:not([type=checkbox]), .sec textarea, .sec select { min-height: 40px; border: 1.5px solid var(--rule); border-radius: 3px; background: var(--paper-hi); padding: 0 .6rem; font-weight: 400; font-size: .95rem; }
.sec textarea { padding: .5rem .6rem; resize: vertical; line-height: 1.6; }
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
.fields { padding: 0; margin: 0; border-top: 1.5px solid var(--ink); }
.add-link { align-self: flex-start; min-height: 40px; border: 0; background: transparent; color: var(--red); font-weight: 700; cursor: pointer; padding: 0; }
.add-block { width: 100%; min-height: 56px; margin-top: 22px; border: 1.5px dashed var(--ink); background: transparent; font-family: var(--serif); font-weight: 700; font-size: 1.05rem; cursor: pointer; }
.add-block:hover { border-color: var(--red); color: var(--red); background: var(--red-wash); }
.ico { width: 36px; height: 36px; border: 0; border-radius: 3px; background: transparent; cursor: pointer; color: var(--pencil); }
.ico:hover:not([disabled]) { background: var(--red-wash); color: var(--ink); }
.ico[disabled] { opacity: .3; }
.danger { border-bottom: 0; margin-top: 30px; }
.danger h2 { color: var(--red); }
</style>
