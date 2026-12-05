<script setup lang="ts">
import type { Answers } from '#shared/schema'
import { ITEM_STATUSES, statusFromLabel, statusLabel } from '#shared/status'
import { columnLetter, shiftFormulaRows } from '#shared/formula'
import { Workbook, answerCell, type ApiItem, type TabModel, type WorkbookData, type ExtraColumn } from '~/utils/workbook'
import type { CellEdit, GridColumn } from '~/components/SheetGrid.vue'

definePageMeta({ middleware: 'admin' })
const route = useRoute()
const formId = Number(route.params.id)

const data = shallowRef<WorkbookData | null>(null)
const wb = shallowRef<Workbook | null>(null)
const version = ref(0)
const loadError = ref('')
const tabIndex = ref(0)
const toast = ref('')
const syncedAt = ref<Date | null>(null)
const saving = ref(0)
let toastTimer: ReturnType<typeof setTimeout> | undefined
function say(msg: string) {
  toast.value = msg
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = '' }, 4000)
}

useHead(() => ({ title: `${data.value?.form.title ?? '試算表'}｜題目徵集後台` }))

function build(next: WorkbookData) {
  const old = wb.value
  data.value = next
  wb.value = new Workbook(next)
  old?.destroy()
  if (tabIndex.value >= wb.value.tabs.length) tabIndex.value = 0
  version.value++
  syncedAt.value = new Date()
}

async function load(silent = false) {
  try {
    const next = await $fetch<WorkbookData>(`/api/admin/forms/${formId}/workbook`)
    if (silent && data.value && JSON.stringify({ ...next, fetchedAt: '' }) === JSON.stringify({ ...data.value, fetchedAt: '' })) {
      syncedAt.value = new Date()
      return
    }
    const before = data.value?.items.length ?? 0
    build(next)
    if (silent && next.items.length > before) say(`來了 ${next.items.length - before} 筆新投稿`)
  } catch (err) {
    if (!silent) loadError.value = errorText(err, '讀不到這份表單')
  }
}
await load()

/* 每 20 秒同步一次；正在編輯、有東西在存、或抽屜有未存修改時先跳過 */
const grid = ref<{
  focus: () => void, moveTo: (vi: number, col: number) => void, editing: boolean, editValue: string
  active: { row: number, col: number, raw: string, editable: boolean }
  selection: { rows: number[], c1: number, c2: number }
  startEdit: (v?: string) => void, commitEdit: (m?: 'none' | 'down') => void, cancelEdit: () => void
} | null>(null)
let poll: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  poll = setInterval(() => {
    if (document.hidden || saving.value || grid.value?.editing || drawerItem.value) return
    load(true)
  }, 20_000)
})
onBeforeUnmount(() => { clearInterval(poll); wb.value?.destroy() })

const tab = computed<TabModel | null>(() => { void version.value; return wb.value?.tabs[tabIndex.value] ?? null })
const group = computed(() => data.value?.form.schema.groups.find(g => g.key === tab.value?.tab.groupKey) ?? null)
const isResponses = computed(() => tab.value?.tab.kind === 'responses')

/* ───────── 篩選、搜尋、排序（只影響畫面，不改公式看到的列順序） ───────── */
const statusFilter = ref<string>('active')
const search = ref('')
const sort = ref<{ col: number, dir: 'asc' | 'desc' } | null>(null)
watch(tabIndex, () => { sort.value = null; search.value = '' })

const viewRows = computed<number[]>(() => {
  void version.value
  const t = tab.value
  const w = wb.value
  if (!t || !w) return []
  if (t.tab.kind === 'free') return Array.from({ length: t.rowCount }, (_, i) => i)
  let rows = t.items.map((_, i) => i + 1)
  const sf = statusFilter.value
  if (sf === 'active') rows = rows.filter(r => t.items[r - 1]!.status !== 'trashed')
  else if (sf !== 'all') rows = rows.filter(r => t.items[r - 1]!.status === sf)
  const q = search.value.trim().toLowerCase()
  if (q) rows = rows.filter(r => t.columns.some((_, c) => w.value(t, r, c).toLowerCase().includes(q)))
  if (sort.value) {
    const { col, dir } = sort.value
    const m = dir === 'asc' ? 1 : -1
    rows = [...rows].sort((a, b) => {
      const va = w.engine.getCellValue({ sheet: t.sheetId, row: a, col })
      const vb = w.engine.getCellValue({ sheet: t.sheetId, row: b, col })
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * m
      const sa = w.value(t, a, col)
      const sb = w.value(t, b, col)
      if (!sa && sb) return 1
      if (sa && !sb) return -1
      return sa.localeCompare(sb, 'zh-Hant') * m
    })
  }
  return rows
})

const statusCounts = computed(() => {
  void version.value
  const items = tab.value?.items ?? []
  const counts: Record<string, number> = { all: items.length, active: 0 }
  for (const i of items) {
    counts[i.status] = (counts[i.status] ?? 0) + 1
    if (i.status !== 'trashed') counts.active!++
  }
  return counts
})

const gridColumns = computed<GridColumn[]>(() => (tab.value?.columns ?? []).map(c => ({
  key: c.key,
  title: c.title,
  width: c.width,
  align: c.kind === 'id' ? 'right' as const : undefined,
  options: c.kind === 'status' || c.kind === 'field' || c.kind === 'respondent' ? c.options : undefined
})))

/* ───────── 取值與樣式 ───────── */
const getValue = (row: number, col: number) => (tab.value && wb.value ? wb.value.value(tab.value, row, col) : '')
const getRaw = (row: number, col: number) => (tab.value && wb.value ? wb.value.raw(tab.value, row, col) : '')
function canEdit(row: number, col: number) {
  const t = tab.value
  if (!t) return false
  if (t.tab.kind === 'free') return true
  if (row < 1) return false
  const c = t.columns[col]
  if (!c) return false
  if (c.kind === 'id' || c.kind === 'created') return false
  if ((c.kind === 'field' || c.kind === 'respondent') && c.field?.type === 'checkbox') return false
  return true
}
function cellClass(row: number, col: number) {
  const t = tab.value
  const w = wb.value
  if (!t || !w) return undefined
  const cls: string[] = []
  if (w.isError(t, row, col)) cls.push('c-err')
  const c = t.columns[col]
  if (t.tab.kind === 'responses') {
    if (c?.kind === 'id' || c?.kind === 'created') cls.push('c-meta')
    if (c?.kind === 'status') cls.push(`c-status c-status--${t.items[row - 1]?.status}`)
    if (w.isFilled(t, row, col)) cls.push('c-fill')
  } else if (w.engine.doesCellHaveFormula({ sheet: t.sheetId, row, col })) cls.push('c-formula')
  const v = w.engine.getCellValue({ sheet: t.sheetId, row, col })
  // 自由分頁：文字太長而右邊是空格時，像 Google 試算表一樣延伸過去顯示
  if (t.tab.kind === 'free' && typeof v === 'string' && v && col + 1 < t.columns.length
    && w.engine.getCellValue({ sheet: t.sheetId, row, col: col + 1 }) === null) cls.push('c-spill')
  if (typeof v === 'number' && c?.kind !== 'id') cls.push('c-num')
  return cls.join(' ')
}
function rowClass(row: number) {
  const it = tab.value?.items[row - 1]
  return it && it.status === 'trashed' ? 'r-trashed' : undefined
}
const isLong = (col: number) => {
  const c = tab.value?.columns[col]
  return c?.field?.type === 'textarea' || c?.kind === 'note'
}

/* ───────── 寫回 ───────── */
async function track<T>(p: Promise<T>): Promise<T> {
  saving.value++
  try { return await p } finally { saving.value-- }
}

function applyItems(updated: ApiItem[]) {
  const d = data.value
  const w = wb.value
  if (!d || !w) return
  for (const u of updated) {
    const idx = d.items.findIndex(i => i.id === u.id)
    if (idx >= 0) Object.assign(d.items[idx]!, u)
  }
  // 同一份投稿的投稿人欄位會出現在好幾列（甚至好幾個分頁），一起更新
  const subs = new Set(updated.map(u => u.submissionId))
  for (const t of w.tabs) {
    if (t.tab.kind !== 'responses') continue
    t.items.forEach((item, i) => {
      const fresh = updated.find(u => u.id === item.id)
      if (fresh) Object.assign(item, fresh)
      if (!subs.has(item.submissionId)) return
      const row = i + 1
      t.columns.forEach((c, col) => {
        if (c.kind === 'respondent') w.set(t, row, col, answerCell(c.field!, item.respondent, d.files))
        else if (fresh && c.kind === 'field') w.set(t, row, col, answerCell(c.field!, item.data, d.files))
        else if (fresh && c.kind === 'status') w.set(t, row, col, statusLabel(item.status))
        else if (fresh && c.kind === 'note') w.setText(t, row, col, item.note)
      })
    })
  }
  version.value++
}

async function patchItem(item: ApiItem, body: Record<string, unknown>) {
  const updated = await track($fetch<ApiItem[]>(`/api/admin/items/${item.id}`, { method: 'PATCH', body }))
  applyItems(updated)
}

/** 選單欄位：畫面上顯示的是選項名稱，存的是選項代號 */
function optionValue(options: { value: string, label: string }[] | undefined, text: string) {
  const t = text.trim()
  return options?.find(o => o.label === t || o.value === t)?.value
}

async function commit(edits: CellEdit[]) {
  const t = tab.value
  const w = wb.value
  const d = data.value
  if (!t || !w || !d) return
  const cellWrites: { row: string, col: string, raw: string }[] = []
  const itemPatches = new Map<number, { item: ApiItem, answers: Answers, respondent: Answers, status?: string, note?: string }>()
  const bad: string[] = []

  for (const e of edits) {
    if (!canEdit(e.row, e.col)) continue
    if (t.tab.kind === 'free') {
      cellWrites.push({ row: String(e.row), col: String(e.col), raw: e.raw })
      w.set(t, e.row, e.col, e.raw === '' ? null : e.raw)
      continue
    }
    const item = t.items[e.row - 1]!
    const c = t.columns[e.col]!
    const p = itemPatches.get(item.id) ?? { item, answers: {}, respondent: {} }
    itemPatches.set(item.id, p)
    if (c.kind === 'extra') {
      cellWrites.push({ row: String(item.id), col: c.key, raw: e.raw })
      if (e.raw === '' && c.extra?.fill) w.set(t, e.row, e.col, shiftFormulaRows(c.extra.fill, 2, e.row + 1))
      else w.set(t, e.row, e.col, e.raw === '' ? null : e.raw)
      continue
    }
    if (c.kind === 'status') {
      const s = statusFromLabel(e.raw)
      if (!s) { bad.push(`「${e.raw}」不是狀態選項`); continue }
      p.status = s
      w.set(t, e.row, e.col, statusLabel(s))
      continue
    }
    if (c.kind === 'note') { p.note = e.raw; w.setText(t, e.row, e.col, e.raw); continue }
    const field = c.field!
    const target = c.kind === 'respondent' ? p.respondent : p.answers
    if (field.type === 'select' || field.type === 'radio') {
      const v = e.raw === '' ? '' : optionValue(c.options, e.raw)
      if (v === undefined) { bad.push(`「${field.label}」沒有「${e.raw}」這個選項`); continue }
      target[field.key] = v
    } else {
      target[field.key] = e.raw
      w.setText(t, e.row, e.col, e.raw)
    }
  }
  version.value++
  if (bad.length) say(bad[0]!)

  try {
    if (cellWrites.length) {
      await track($fetch(`/api/admin/tabs/${t.tab.id}/cells`, { method: 'PUT', body: { cells: cellWrites } }))
      for (const cw of cellWrites) {
        const i = d.cells.findIndex(x => x.tabId === t.tab.id && x.row === cw.row && x.col === cw.col)
        if (cw.raw === '') { if (i >= 0) d.cells.splice(i, 1) }
        else if (i >= 0) d.cells[i]!.raw = cw.raw
        else d.cells.push({ tabId: t.tab.id, ...cw })
      }
    }
    for (const p of itemPatches.values()) {
      const body: Record<string, unknown> = {}
      if (p.status !== undefined) body.status = p.status
      if (p.note !== undefined) body.note = p.note
      if (Object.keys(p.answers).length) body.answers = p.answers
      if (Object.keys(body).length) await patchItem(p.item, body)
      if (Object.keys(p.respondent).length) await patchItem(p.item, { scope: 'respondent', answers: p.respondent })
    }
    version.value++
  } catch (err) {
    say(`沒有存到：${errorText(err)}，已重新載入`)
    await load()
  }
}

/* ───────── 欄寬與自訂欄 ───────── */
let metaTimer: ReturnType<typeof setTimeout> | undefined
function saveMeta(t: TabModel) {
  clearTimeout(metaTimer)
  metaTimer = setTimeout(() => {
    track($fetch(`/api/admin/tabs/${t.tab.id}`, { method: 'PATCH', body: { meta: t.tab.meta } })).catch(err => say(errorText(err)))
  }, 500)
}
function resize(key: string, width: number) {
  const t = tab.value
  if (!t) return
  const c = t.columns.find(x => x.key === key)
  if (c) c.width = width
  t.tab.meta.widths = { ...(t.tab.meta.widths ?? {}), [key]: width }
  version.value++
  saveMeta(t)
}

async function updateMeta(t: TabModel, meta: TabModel['tab']['meta'], msg: string) {
  try {
    await track($fetch(`/api/admin/tabs/${t.tab.id}`, { method: 'PATCH', body: { meta } }))
    await load()
    say(msg)
  } catch (err) { say(errorText(err)) }
}

function addColumn() {
  const t = tab.value
  if (!t) return
  const cols = [...(t.tab.meta.columns ?? [])]
  const n = cols.length + 1
  cols.push({ id: `x${Date.now().toString(36)}`, title: `自訂欄 ${n}` })
  updateMeta(t, { ...t.tab.meta, columns: cols }, `已新增「自訂欄 ${n}」，在格子裡打 = 就能寫公式`).then(() => {
    nextTick(() => grid.value?.moveTo(0, (tab.value?.columns.length ?? 1) - 1))
  })
}
function addRows() {
  const t = tab.value
  if (!t) return
  updateMeta(t, { ...t.tab.meta, rows: (t.tab.meta.rows ?? 50) + 50 }, '已多加 50 列')
}
function addCols() {
  const t = tab.value
  if (!t) return
  updateMeta(t, { ...t.tab.meta, cols: Math.min(52, (t.tab.meta.cols ?? 12) + 4) }, '已多加 4 欄')
}

/* 欄位選單 */
const menu = ref<{ col: number, x: number, y: number } | null>(null)
const menuColumn = computed(() => (menu.value ? tab.value?.columns[menu.value.col] : undefined))
const rename = ref('')
const fill = ref('')
function openMenu(col: number, rect: DOMRect) {
  menu.value = { col, x: Math.min(rect.left, window.innerWidth - 300), y: rect.bottom + 4 }
  const c = tab.value?.columns[col]
  rename.value = c?.extra?.title ?? ''
  fill.value = c?.extra?.fill ?? ''
}
function sortBy(dir: 'asc' | 'desc' | null) {
  if (!menu.value) return
  sort.value = dir ? { col: menu.value.col, dir } : null
  menu.value = null
  grid.value?.focus()
}
function saveExtra(patch: Partial<ExtraColumn> | null) {
  const t = tab.value
  const c = menuColumn.value
  if (!t || !c?.extra) return
  const cols = (t.tab.meta.columns ?? []).flatMap(x => x.id !== c.extra!.id ? [x] : patch ? [{ ...x, ...patch }] : [])
  menu.value = null
  updateMeta(t, { ...t.tab.meta, columns: cols }, patch ? '已更新欄位' : `已刪除「${c.title}」`)
}

/* ───────── 分頁 ───────── */
async function addTab() {
  try {
    const res = await track($fetch<{ id: number }>(`/api/admin/forms/${formId}/tabs`, { method: 'POST', body: { name: '工作表' } }))
    await load()
    tabIndex.value = wb.value?.tabs.findIndex(t => t.tab.id === res.id) ?? 0
  } catch (err) { say(errorText(err)) }
}
const renamingTab = ref<number | null>(null)
const tabName = ref('')
function startRenameTab(i: number) {
  const t = wb.value?.tabs[i]
  if (!t || t.tab.kind !== 'free') return
  renamingTab.value = i
  tabName.value = t.tab.name
  nextTick(() => document.getElementById('tab-rename')?.focus())
}
async function finishRenameTab() {
  const i = renamingTab.value
  renamingTab.value = null
  const t = i === null ? null : wb.value?.tabs[i]
  if (!t || !tabName.value.trim() || tabName.value === t.tab.name) return
  try {
    await track($fetch(`/api/admin/tabs/${t.tab.id}`, { method: 'PATCH', body: { name: tabName.value } }))
    await load()
    say('分頁已改名，公式裡的參照也一起改好了')
  } catch (err) { say(errorText(err)) }
}
async function deleteTab(i: number) {
  const t = wb.value?.tabs[i]
  if (!t || t.tab.kind !== 'free') return
  if (!window.confirm(`刪除「${t.tab.name}」分頁？裡面的格子會一起刪掉，其他分頁引用它的公式會變成 #REF!。`)) return
  try {
    await track($fetch(`/api/admin/tabs/${t.tab.id}`, { method: 'DELETE' }))
    tabIndex.value = 0
    await load()
  } catch (err) { say(errorText(err)) }
}

/* ───────── 公式列 ───────── */
const active = computed(() => { void version.value; return grid.value?.active ?? { row: -1, col: 0, raw: '', editable: false } })
const address = computed(() => (active.value.row >= 0 ? `${columnLetter(active.value.col)}${active.value.row + 1}` : ''))
const barValue = computed({
  get: () => (grid.value?.editing ? grid.value.editValue : active.value.raw),
  set: (v: string) => {
    if (!grid.value) return
    if (!grid.value.editing) grid.value.startEdit(v)
    else grid.value.editValue = v
  }
})
function barKey(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); grid.value?.commitEdit('down') }
  if (e.key === 'Escape') { e.preventDefault(); grid.value?.cancelEdit() }
}
const activeError = computed(() => {
  void version.value
  const t = tab.value
  if (!t || !wb.value || active.value.row < 0) return ''
  return wb.value.errorMessage(t, active.value.row, active.value.col)
})

/* ───────── 批次狀態 ───────── */
const bulk = ref('')
async function applyBulk() {
  const t = tab.value
  const sel = grid.value?.selection
  if (!t || !sel || !bulk.value) return
  const statusCol = t.columns.findIndex(c => c.kind === 'status')
  const label = statusLabel(bulk.value)
  const edits = sel.rows.filter(r => r >= 1).map(row => ({ row, col: statusCol, raw: label }))
  bulk.value = ''
  await commit(edits)
  say(`已把 ${edits.length} 列標成「${label}」`)
  grid.value?.focus()
}

/* ───────── 抽屜 ───────── */
const drawerRow = ref<number | null>(null)
const drawerItem = computed(() => {
  void version.value
  return drawerRow.value !== null && tab.value?.tab.kind === 'responses' ? tab.value.items[drawerRow.value - 1] ?? null : null
})
const drawerViewIndex = computed(() => (drawerRow.value === null ? -1 : viewRows.value.indexOf(drawerRow.value)))
function openRow(row: number) {
  if (tab.value?.tab.kind !== 'responses' || row < 1) return
  drawerRow.value = row
  const vi = viewRows.value.indexOf(row)
  if (vi >= 0) grid.value?.moveTo(vi, grid.value.active.col)
}
function stepDrawer(d: number) {
  const vi = drawerViewIndex.value + d
  const row = viewRows.value[vi]
  if (row !== undefined) { drawerRow.value = row; grid.value?.moveTo(vi, 0) }
}
async function saveDrawer(patch: { status?: string, note?: string, answers?: Answers, respondent?: Answers }) {
  const item = drawerItem.value
  if (!item) return
  try {
    const body: Record<string, unknown> = {}
    if (patch.status) body.status = patch.status
    if (patch.note !== undefined) body.note = patch.note
    if (patch.answers) body.answers = patch.answers
    if (Object.keys(body).length) await patchItem(item, body)
    if (patch.respondent) await patchItem(item, { scope: 'respondent', answers: patch.respondent })
    say(patch.status ? `已標成「${statusLabel(patch.status)}」` : '已儲存')
  } catch (err) { say(errorText(err)) }
}
watch(tabIndex, () => { drawerRow.value = null })

/* ───────── 匯出 ───────── */
async function doExport(kind: 'csv' | 'xlsx') {
  const { exportCsv, exportXlsx } = await import('~/utils/export')
  if (!wb.value || !tab.value || !data.value) return
  if (kind === 'csv') exportCsv(wb.value, tab.value, data.value.form.title)
  else exportXlsx(wb.value, data.value.form.title)
}

const publicPath = computed(() => `/${data.value?.form.eventSlug}/${data.value?.form.slug}`)
const syncLabel = computed(() => {
  if (saving.value) return '儲存中…'
  return syncedAt.value ? `已同步 ${syncedAt.value.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}` : ''
})
</script>

<template>
  <AdminShell wide>
    <div v-if="loadError" class="fail">
      <p>{{ loadError }}</p>
      <NuxtLink to="/admin" class="btn">回到表單列表</NuxtLink>
    </div>
    <div v-else-if="data && wb && tab" class="book" @keydown.esc="menu = null">
      <!-- 工具列 -->
      <div class="tools">
        <div class="tools__title">
          <h1>{{ data.form.title }}</h1>
          <span class="tools__sync" aria-live="polite">{{ syncLabel }}</span>
        </div>
        <div class="tools__row">
          <template v-if="isResponses">
            <label class="tools__search">
              <span class="sr-only">搜尋這個分頁</span>
              <input v-model="search" type="search" placeholder="搜尋暱稱、作品、題目…">
            </label>
            <label class="tools__select">
              <span class="sr-only">依狀態篩選</span>
              <select v-model="statusFilter">
                <option value="active">全部（不含垃圾桶）{{ statusCounts.active }}</option>
                <option v-for="s in ITEM_STATUSES" :key="s.value" :value="s.value">{{ s.label }} {{ statusCounts[s.value] ?? 0 }}</option>
                <option value="all">真的全部 {{ statusCounts.all }}</option>
              </select>
            </label>
            <label class="tools__select">
              <span class="sr-only">把選取的列標成</span>
              <select v-model="bulk" @change="applyBulk">
                <option value="" disabled>把選取列標成…</option>
                <option v-for="s in ITEM_STATUSES" :key="s.value" :value="s.value">{{ s.label }}</option>
              </select>
            </label>
            <button type="button" class="btn btn--sm" @click="addColumn">新增欄</button>
          </template>
          <template v-else>
            <button type="button" class="btn btn--sm" @click="addRows">多 50 列</button>
            <button type="button" class="btn btn--sm" @click="addCols">多 4 欄</button>
          </template>
          <span class="tools__gap" />
          <button type="button" class="btn btn--ghost btn--sm" @click="doExport('csv')">匯出 CSV</button>
          <button type="button" class="btn btn--ghost btn--sm" @click="doExport('xlsx')">匯出 Excel</button>
          <NuxtLink :to="`/admin/forms/${formId}/summary`" class="btn btn--ghost btn--sm">統計</NuxtLink>
          <NuxtLink :to="`/admin/forms/${formId}/edit`" class="btn btn--ghost btn--sm">編輯表單</NuxtLink>
          <a :href="publicPath" target="_blank" rel="noopener" class="btn btn--ghost btn--sm">表單頁</a>
        </div>
      </div>

      <!-- 公式列 -->
      <div class="fbar">
        <span class="fbar__addr" aria-label="目前儲存格">{{ address }}</span>
        <span class="fbar__fx" aria-hidden="true">fx</span>
        <input
          v-model="barValue"
          class="fbar__input"
          :readonly="!active.editable"
          :placeholder="active.editable ? '輸入內容，或打 = 開始寫公式，例如 =COUNTIF(題目!K:K,&quot;採用&quot;)' : '這一格是投稿資料，不能直接改'"
          aria-label="儲存格內容"
          spellcheck="false"
          @keydown="barKey"
        >
        <span v-if="activeError" class="fbar__err" role="status">{{ activeError }}</span>
      </div>

      <div class="sheet-wrap">
        <SheetGrid
          :key="`${tab.tab.id}`"
          ref="grid"
          :columns="gridColumns"
          :view-rows="viewRows"
          :header-row="isResponses"
          :version="version"
          :get-value="getValue"
          :get-raw="getRaw"
          :can-edit="canEdit"
          :cell-class="cellClass"
          :row-class="rowClass"
          :is-long="isLong"
          :sort-col="sort?.col ?? null"
          :sort-dir="sort?.dir"
          @commit="commit"
          @resize="resize"
          @header-menu="openMenu"
          @open-row="openRow"
        >
          <template #empty>
            <template v-if="isResponses && !tab.items.length">還沒有投稿。把投稿連結分享出去，第一筆進來就會出現在這裡。</template>
            <template v-else>沒有符合目前篩選的資料列</template>
          </template>
        </SheetGrid>
      </div>

      <!-- 分頁標籤 -->
      <nav class="tabs" aria-label="分頁">
        <div class="tabs__list" role="tablist">
          <template v-for="(t, i) in wb.tabs" :key="t.tab.id">
            <input
              v-if="renamingTab === i"
              id="tab-rename"
              v-model="tabName"
              class="tabs__rename"
              aria-label="分頁名稱"
              @keydown.enter.prevent="finishRenameTab"
              @keydown.esc.prevent="renamingTab = null"
              @blur="finishRenameTab"
            >
            <button
              v-else
              type="button"
              role="tab"
              class="tabs__tab"
              :class="{ 'tabs__tab--on': i === tabIndex, 'tabs__tab--free': t.tab.kind === 'free' }"
              :aria-selected="i === tabIndex"
              :title="t.tab.kind === 'free' ? '雙擊改名' : '投稿回應'"
              @click="tabIndex = i"
              @dblclick="startRenameTab(i)"
            >
              {{ t.tab.name }}
              <small v-if="t.tab.kind === 'responses'">{{ t.items.filter(x => x.status !== 'trashed').length }}</small>
            </button>
          </template>
          <button type="button" class="tabs__add" aria-label="新增工作表" title="新增工作表" @click="addTab">＋</button>
        </div>
        <div v-if="tab.tab.kind === 'free'" class="tabs__ops">
          <button type="button" class="btn btn--ghost btn--sm" @click="startRenameTab(tabIndex)">改名</button>
          <button type="button" class="btn btn--ghost btn--sm" @click="deleteTab(tabIndex)">刪除分頁</button>
        </div>
        <p class="tabs__hint">
          <template v-if="isResponses">雙擊或 Enter 編輯、Shift+Enter 或點列號展開整列</template>
          <template v-else>格子裡打 = 開始寫公式，可以引用其他分頁</template>
        </p>
      </nav>

      <!-- 欄位選單 -->
      <div v-if="menu && menuColumn" class="menu-backdrop" @click="menu = null" />
      <div v-if="menu && menuColumn" class="menu" :style="{ left: `${menu.x}px`, top: `${menu.y}px` }" role="menu">
        <p class="menu__title">{{ columnLetter(menu.col) }} 欄<template v-if="menuColumn.title">．{{ menuColumn.title }}</template></p>
        <template v-if="isResponses">
          <button type="button" role="menuitem" @click="sortBy('asc')">由小到大排序</button>
          <button type="button" role="menuitem" @click="sortBy('desc')">由大到小排序</button>
          <button v-if="sort" type="button" role="menuitem" @click="sortBy(null)">取消排序（回到投稿順序）</button>
        </template>
        <form v-if="menuColumn.extra" class="menu__form" @submit.prevent="saveExtra({ title: rename, fill: fill || undefined })">
          <label>欄名<input v-model="rename" maxlength="40"></label>
          <label>整欄公式
            <input v-model="fill" placeholder="=LEN(H2)" spellcheck="false">
            <small>以第 2 列為準來寫，會自動套到每一列（自己打過的格子不受影響）</small>
          </label>
          <div class="menu__actions">
            <button type="submit" class="btn btn--red btn--sm">套用</button>
            <button type="button" class="btn btn--ghost btn--sm" @click="saveExtra(null)">刪除此欄</button>
          </div>
        </form>
        <p v-if="!isResponses" class="menu__note">自由分頁的欄寬可以拖曳表頭右緣調整。</p>
      </div>

      <RowDrawer
        v-if="drawerItem && group"
        :item="drawerItem"
        :schema="data.form.schema"
        :files="data.files.filter(f => f.submissionId === drawerItem!.submissionId)"
        :group="group"
        :position="String((drawerRow ?? 0) + 1)"
        :has-prev="drawerViewIndex > 0"
        :has-next="drawerViewIndex >= 0 && drawerViewIndex < viewRows.length - 1"
        @close="drawerRow = null; grid?.focus()"
        @prev="stepDrawer(-1)"
        @next="stepDrawer(1)"
        @save="saveDrawer"
      />

      <Transition name="fade"><p v-if="toast" class="toast" role="status">{{ toast }}</p></Transition>
    </div>
  </AdminShell>
</template>

<style scoped>
.book { height: calc(100dvh - 52px); display: flex; flex-direction: column; }
.fail { padding: 48px 24px; text-align: center; display: grid; gap: 1rem; justify-items: center; }

.tools { padding: 10px clamp(12px, 2vw, 20px) 8px; border-bottom: 1px solid var(--rule); display: flex; flex-direction: column; gap: 8px; }
.tools__title { display: flex; align-items: baseline; gap: 1rem; min-width: 0; }
.tools__title h1 { font-size: 1.25rem; letter-spacing: .06em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tools__sync { font-size: .78rem; color: var(--pencil); white-space: nowrap; }
.tools__row { display: flex; align-items: center; gap: .45rem; flex-wrap: wrap; }
.tools__gap { flex: 1; }
.tools__search input, .tools__select select {
  min-height: 36px; border: 1.5px solid var(--rule); border-radius: 4px; background: var(--paper-hi); padding: 0 .6rem; font-size: .88rem;
}
.tools__search input { width: min(260px, 60vw); }
.tools__search input:focus-visible, .tools__select select:focus-visible { border-color: var(--red); box-shadow: 0 0 0 3px var(--red-wash); outline: none; }

.fbar { display: flex; align-items: center; gap: 0; border-bottom: 1.5px solid var(--ink); background: var(--paper); min-height: 38px; }
.fbar__addr { width: 72px; flex: 0 0 auto; text-align: center; font-variant-numeric: tabular-nums; font-size: .86rem; font-weight: 700; border-right: 1px solid var(--rule); align-self: stretch; display: grid; place-items: center; }
.fbar__fx { padding: 0 .7rem; color: var(--red); font-family: var(--serif); font-style: italic; font-weight: 700; }
.fbar__input { flex: 1; min-width: 0; min-height: 38px; border: 0; background: transparent; font-size: .92rem; padding: 0 .4rem; }
.fbar__input:focus-visible { box-shadow: inset 0 -2px 0 var(--red); border-radius: 0; outline: none; }
.fbar__input[readonly] { color: var(--pencil); }
.fbar__err { color: var(--red); font-size: .8rem; padding: 0 .8rem; max-width: 40%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.sheet-wrap { flex: 1; min-height: 0; }
.sheet-wrap :deep(.c-meta) { color: var(--pencil); }
.sheet-wrap :deep(.c-err) { color: var(--red); font-weight: 700; }
.sheet-wrap :deep(.c-fill) { color: color-mix(in srgb, var(--ink) 72%, var(--red)); font-style: italic; }
.sheet-wrap :deep(.c-formula) { color: color-mix(in srgb, var(--ink) 80%, var(--red)); }
.sheet-wrap :deep(.c-num) { text-align: right; font-variant-numeric: tabular-nums; }
.sheet-wrap :deep(.c-status) { font-weight: 700; }
.sheet-wrap :deep(.c-spill) { overflow: visible; text-overflow: clip; position: relative; z-index: 1; }
.sheet-wrap :deep(.c-status--accepted) { color: var(--ok); }
.sheet-wrap :deep(.c-status--rejected) { color: var(--red); }
.sheet-wrap :deep(.c-status--maybe), .sheet-wrap :deep(.c-status--revise) { color: #9a6a00; }
.sheet-wrap :deep(.c-status--duplicate), .sheet-wrap :deep(.c-status--trashed) { color: var(--pencil); font-weight: 400; }
.sheet-wrap :deep(.r-trashed .grid__cell) { text-decoration: line-through; text-decoration-color: var(--rule); color: var(--pencil); }

.tabs { display: flex; align-items: center; gap: .6rem; border-top: 1.5px solid var(--ink); background: var(--paper); padding: 0 8px; min-height: 44px; overflow-x: auto; }
.tabs__list { display: flex; align-items: stretch; align-self: stretch; }
.tabs__tab {
  display: inline-flex; align-items: center; gap: .4rem; min-height: 44px; padding: 0 1rem; border: 0;
  border-right: 1px solid var(--rule); background: transparent; cursor: pointer; white-space: nowrap; font-size: .9rem; color: var(--pencil);
}
.tabs__tab small { font-size: .74rem; color: var(--red); font-weight: 700; }
.tabs__tab:hover { color: var(--ink); background: var(--red-wash); }
.tabs__tab--on { color: var(--ink); font-weight: 700; background: var(--paper-hi); box-shadow: inset 0 3px 0 var(--red); }
.tabs__tab--free { font-family: var(--serif); }
.tabs__rename { width: 9rem; min-height: 44px; border: 2px solid var(--red); padding: 0 .6rem; background: var(--paper-hi); }
.tabs__add { width: 44px; min-height: 44px; border: 0; background: transparent; color: var(--red); font-size: 1.2rem; cursor: pointer; }
.tabs__add:hover { background: var(--red-wash); }
.tabs__ops { display: flex; gap: .2rem; }
.tabs__hint { margin-left: auto; font-size: .76rem; color: var(--pencil); white-space: nowrap; padding-right: 8px; }
@media (max-width: 900px) { .tabs__hint { display: none; } }

.menu-backdrop { position: fixed; inset: 0; z-index: 49; }
.menu {
  position: fixed; z-index: 50; width: 290px; padding: 8px; background: var(--paper-hi);
  border: 1.5px solid var(--ink); box-shadow: 0 18px 40px -16px rgba(0,0,0,.45); display: flex; flex-direction: column;
}
.menu__title { font-family: var(--serif); font-weight: 900; padding: 4px 8px 8px; border-bottom: 1px solid var(--rule); margin-bottom: 4px; }
.menu > button { text-align: left; min-height: 38px; padding: 0 8px; border: 0; background: transparent; cursor: pointer; border-radius: 3px; }
.menu > button:hover { background: var(--red-wash); color: var(--red); }
.menu__form { display: flex; flex-direction: column; gap: .7rem; padding: 8px; border-top: 1px solid var(--rule); margin-top: 4px; }
.menu__form label { display: flex; flex-direction: column; gap: .25rem; font-weight: 700; font-size: .85rem; }
.menu__form input { min-height: 36px; border: 1.5px solid var(--rule); background: var(--paper); padding: 0 .5rem; font-weight: 400; }
.menu__form small { font-weight: 400; color: var(--pencil); font-size: .76rem; line-height: 1.5; }
.menu__actions { display: flex; justify-content: space-between; }
.menu__note { font-size: .8rem; color: var(--pencil); padding: 4px 8px; }

.toast { position: fixed; bottom: 60px; left: 50%; transform: translateX(-50%); z-index: 60; background: var(--ink); color: var(--paper); padding: .6rem 1.1rem; border-radius: 4px; max-width: calc(100vw - 32px); box-shadow: 0 10px 30px rgba(0,0,0,.3); }
.fade-enter-active, .fade-leave-active { transition: opacity .2s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
</style>
