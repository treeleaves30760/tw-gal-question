<script setup lang="ts">
import { columnLetter } from '#shared/formula'

/**
 * 試算表格線。只管「看、選、打字、貼上」，資料怎麼存由父層決定：
 * 父層提供取值函式與可編輯判斷，這裡把使用者的修改以 commit 事件丟回去。
 *
 * 座標一律是公式引擎裡的 (row, col)，0-based；viewRows 決定畫面上的排列（篩選、排序後）。
 *
 * 中文輸入法：鍵盤焦點永遠在一個 textarea（sink）上，它就疊在作用中的儲存格位置。
 * 使用者一開始組字，sink 直接變成編輯器，組字不會被打斷，跟 Google 試算表的手感一樣。
 */

export interface GridColumn { key: string, title: string, width: number, align?: 'left' | 'right', options?: { value: string, label: string }[] }
export interface CellEdit { row: number, col: number, raw: string }

const props = defineProps<{
  columns: GridColumn[]
  viewRows: number[]
  /** 回應分頁的第 1 列是欄位標題，顯示在表頭裡 */
  headerRow: boolean
  version: number
  getValue: (row: number, col: number) => string
  getRaw: (row: number, col: number) => string
  canEdit: (row: number, col: number) => boolean
  cellClass?: (row: number, col: number) => string | undefined
  rowClass?: (row: number) => string | undefined
  /** 長文字欄位編輯時給大一點的框 */
  isLong?: (col: number) => boolean
  sortCol?: number | null
  sortDir?: 'asc' | 'desc'
}>()

const emit = defineEmits<{
  commit: [edits: CellEdit[]]
  resize: [key: string, width: number]
  headerMenu: [col: number, anchor: DOMRect]
  openRow: [row: number]
  select: [row: number, col: number]
}>()

const ROW_H = 32
const HEAD_H = props.headerRow ? 46 : 28
const NUM_W = 56

const scroller = ref<HTMLDivElement | null>(null)
const sink = ref<HTMLTextAreaElement | null>(null)
const scrollTop = ref(0)
const viewportH = ref(600)

/* ───────── 版面 ───────── */
const offsets = computed(() => {
  const out: number[] = []
  let x = NUM_W
  for (const c of props.columns) { out.push(x); x += c.width }
  out.push(x)
  return out
})
const totalWidth = computed(() => offsets.value[offsets.value.length - 1]!)
const totalHeight = computed(() => HEAD_H + props.viewRows.length * ROW_H)
const range = computed(() => {
  const start = Math.max(0, Math.floor((scrollTop.value - HEAD_H) / ROW_H) - 8)
  const end = Math.min(props.viewRows.length, Math.ceil((scrollTop.value + viewportH.value) / ROW_H) + 8)
  return { start, end }
})
const visible = computed(() => props.viewRows.slice(range.value.start, range.value.end).map((row, i) => ({ row, index: range.value.start + i })))

function onScroll() { scrollTop.value = scroller.value?.scrollTop ?? 0 }
let ro: ResizeObserver | undefined
onMounted(() => {
  ro = new ResizeObserver(() => { viewportH.value = scroller.value?.clientHeight ?? 600 })
  if (scroller.value) ro.observe(scroller.value)
  focusSink()
})
onBeforeUnmount(() => ro?.disconnect())

/* ───────── 選取 ───────── */
const active = reactive({ vi: 0, col: 0 })
const anchor = reactive({ vi: 0, col: 0 })
const activeRow = computed(() => props.viewRows[active.vi] ?? -1)
const sel = computed(() => ({
  r1: Math.min(active.vi, anchor.vi), r2: Math.max(active.vi, anchor.vi),
  c1: Math.min(active.col, anchor.col), c2: Math.max(active.col, anchor.col)
}))
const inSel = (vi: number, c: number) => vi >= sel.value.r1 && vi <= sel.value.r2 && c >= sel.value.c1 && c <= sel.value.c2
const multi = computed(() => sel.value.r1 !== sel.value.r2 || sel.value.c1 !== sel.value.c2)

watch(() => props.viewRows, (rows) => {
  if (active.vi >= rows.length) { active.vi = Math.max(0, rows.length - 1); anchor.vi = active.vi }
})
watch(() => props.columns.length, (n) => {
  if (active.col >= n) { active.col = Math.max(0, n - 1); anchor.col = active.col }
})

function moveTo(vi: number, col: number, extend = false) {
  active.vi = Math.max(0, Math.min(props.viewRows.length - 1, vi))
  active.col = Math.max(0, Math.min(props.columns.length - 1, col))
  if (!extend) { anchor.vi = active.vi; anchor.col = active.col }
  ensureVisible()
  emit('select', activeRow.value, active.col)
}

function ensureVisible() {
  const el = scroller.value
  if (!el) return
  const top = HEAD_H + active.vi * ROW_H
  if (top - HEAD_H < el.scrollTop) el.scrollTop = top - HEAD_H
  else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight
  const left = offsets.value[active.col]!
  const right = offsets.value[active.col + 1]!
  if (left - NUM_W < el.scrollLeft) el.scrollLeft = left - NUM_W
  else if (right > el.scrollLeft + el.clientWidth) el.scrollLeft = right - el.clientWidth
}

/* ───────── 編輯 ───────── */
const editing = ref(false)
const editValue = ref('')
const choosing = ref(false) // 下拉選單型欄位
const chooser = ref<HTMLSelectElement | null>(null)
watch(choosing, (on) => { if (on) nextTick(() => chooser.value?.focus()) })
const composing = ref(false)
const activeColumn = computed(() => props.columns[active.col])
const activeEditable = computed(() => activeRow.value >= 0 && props.canEdit(activeRow.value, active.col))
const activeRaw = computed(() => { void props.version; return activeRow.value >= 0 ? props.getRaw(activeRow.value, active.col) : '' })

function focusSink() { nextTick(() => sink.value?.focus({ preventScroll: true })) }

function startEdit(initial?: string) {
  if (!activeEditable.value) return
  if (activeColumn.value?.options) { choosing.value = true; return }
  editing.value = true
  editValue.value = initial ?? activeRaw.value
  nextTick(() => {
    const el = sink.value
    if (!el) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  })
}

function commitEdit(move: 'down' | 'right' | 'up' | 'left' | 'none' = 'down') {
  if (!editing.value) return
  const value = editValue.value
  editing.value = false
  if (value !== activeRaw.value) emit('commit', [{ row: activeRow.value, col: active.col, raw: value }])
  editValue.value = ''
  if (move === 'down') moveTo(active.vi + 1, active.col)
  else if (move === 'up') moveTo(active.vi - 1, active.col)
  else if (move === 'right') moveTo(active.vi, active.col + 1)
  else if (move === 'left') moveTo(active.vi, active.col - 1)
  focusSink()
}
function cancelEdit() {
  editing.value = false
  editValue.value = ''
  focusSink()
}
function choose(value: string) {
  choosing.value = false
  const label = activeColumn.value?.options?.find(o => o.value === value)?.label ?? value
  if (value !== '__keep') emit('commit', [{ row: activeRow.value, col: active.col, raw: label }])
  focusSink()
}

/** 鍵盤：沒在編輯時是導覽，在編輯時交給 textarea，只攔 Enter／Tab／Esc */
function onKey(e: KeyboardEvent) {
  if (composing.value || e.isComposing || e.key === 'Process') return
  const mod = e.metaKey || e.ctrlKey
  if (editing.value) {
    if (e.key === 'Escape') { e.preventDefault(); cancelEdit() }
    else if (e.key === 'Enter' && !e.shiftKey && !e.altKey) { e.preventDefault(); commitEdit(e.ctrlKey || e.metaKey ? 'none' : 'down') }
    else if (e.key === 'Tab') { e.preventDefault(); commitEdit(e.shiftKey ? 'left' : 'right') }
    return
  }
  const page = Math.max(1, Math.floor(viewportH.value / ROW_H) - 2)
  const map: Record<string, [number, number]> = {
    ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1], PageDown: [page, 0], PageUp: [-page, 0]
  }
  if (map[e.key]) {
    e.preventDefault()
    const [dr, dc] = map[e.key]!
    if (mod) {
      moveTo(dr > 0 ? props.viewRows.length - 1 : dr < 0 ? 0 : active.vi, dc > 0 ? props.columns.length - 1 : dc < 0 ? 0 : active.col, e.shiftKey)
    } else {
      moveTo(active.vi + dr, active.col + dc, e.shiftKey)
    }
    return
  }
  if (e.key === 'Tab') { e.preventDefault(); moveTo(active.vi, active.col + (e.shiftKey ? -1 : 1)); return }
  if (e.key === 'Home') { e.preventDefault(); moveTo(mod ? 0 : active.vi, 0, e.shiftKey); return }
  if (e.key === 'End') { e.preventDefault(); moveTo(mod ? props.viewRows.length - 1 : active.vi, props.columns.length - 1, e.shiftKey); return }
  if (e.key === 'Enter' || e.key === 'F2') {
    e.preventDefault()
    if (e.key === 'Enter' && e.shiftKey) { emit('openRow', activeRow.value); return }
    startEdit()
    return
  }
  if (e.key === ' ' && activeColumn.value?.options) { e.preventDefault(); startEdit(); return }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault()
    const edits: CellEdit[] = []
    for (let vi = sel.value.r1; vi <= sel.value.r2; vi++) {
      for (let c = sel.value.c1; c <= sel.value.c2; c++) {
        const row = props.viewRows[vi]!
        if (props.canEdit(row, c) && !props.columns[c]?.options && props.getRaw(row, c) !== '') edits.push({ row, col: c, raw: '' })
      }
    }
    if (edits.length) emit('commit', edits)
    return
  }
  if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); anchor.vi = 0; anchor.col = 0; active.vi = props.viewRows.length - 1; active.col = props.columns.length - 1; return }
  // 其他可見字元：讓它落進 sink，onInput 會轉成編輯
}

function onInput() {
  const el = sink.value
  if (!el) return
  if (!editing.value) {
    if (!activeEditable.value || activeColumn.value?.options) { el.value = ''; return }
    editing.value = true
    editValue.value = el.value
  } else {
    editValue.value = el.value
  }
}
function onCompositionStart() {
  composing.value = true
  if (!editing.value && activeEditable.value && !activeColumn.value?.options) {
    editing.value = true
    editValue.value = ''
  }
}
function onCompositionEnd() {
  composing.value = false
  if (sink.value) editValue.value = sink.value.value
}

watch(editValue, (v) => { if (sink.value && sink.value.value !== v) sink.value.value = v })
watch(editing, (on) => { if (!on && sink.value) sink.value.value = '' })

/* ───────── 滑鼠 ───────── */
let dragging = false
function cellFromEvent(e: MouseEvent): { vi: number, col: number } | null {
  const target = (e.target as HTMLElement).closest<HTMLElement>('[data-vi]')
  if (!target) return null
  return { vi: Number(target.dataset.vi), col: Number(target.dataset.col) }
}
function onMouseDown(e: MouseEvent) {
  if (e.button !== 0) return
  const hit = cellFromEvent(e)
  if (!hit) return
  e.preventDefault()
  if (editing.value) commitEdit('none')
  choosing.value = false
  moveTo(hit.vi, hit.col, e.shiftKey)
  dragging = true
  focusSink()
}
function onMouseMove(e: MouseEvent) {
  if (!dragging) return
  const hit = cellFromEvent(e)
  if (hit && (hit.vi !== active.vi || hit.col !== active.col)) {
    active.vi = hit.vi
    active.col = hit.col
  }
}
function onMouseUp() { dragging = false }
onMounted(() => window.addEventListener('mouseup', onMouseUp))
onBeforeUnmount(() => window.removeEventListener('mouseup', onMouseUp))
function onDblClick(e: MouseEvent) {
  const hit = cellFromEvent(e)
  if (!hit) return
  moveTo(hit.vi, hit.col)
  startEdit()
}

/* ───────── 複製貼上 ───────── */
function onCopy(e: ClipboardEvent) {
  if (editing.value) return
  e.preventDefault()
  const lines: string[] = []
  for (let vi = sel.value.r1; vi <= sel.value.r2; vi++) {
    const cells: string[] = []
    for (let c = sel.value.c1; c <= sel.value.c2; c++) {
      const v = props.getValue(props.viewRows[vi]!, c)
      cells.push(/[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
    }
    lines.push(cells.join('\t'))
  }
  e.clipboardData?.setData('text/plain', lines.join('\n'))
}

function parseTsv(text: string): string[][] {
  const rows: string[][] = [[]]
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === '\t') { rows[rows.length - 1]!.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      rows[rows.length - 1]!.push(cell); cell = ''; rows.push([])
    } else cell += ch
  }
  rows[rows.length - 1]!.push(cell)
  if (rows.length > 1 && rows[rows.length - 1]!.length === 1 && rows[rows.length - 1]![0] === '') rows.pop()
  return rows
}

function onPaste(e: ClipboardEvent) {
  if (editing.value) return
  const text = e.clipboardData?.getData('text/plain')
  if (!text) return
  e.preventDefault()
  const grid = parseTsv(text)
  const edits: CellEdit[] = []
  // 只複製一格時，貼到整個選取範圍
  if (grid.length === 1 && grid[0]!.length === 1 && multi.value) {
    for (let vi = sel.value.r1; vi <= sel.value.r2; vi++) {
      for (let c = sel.value.c1; c <= sel.value.c2; c++) {
        const row = props.viewRows[vi]!
        if (props.canEdit(row, c)) edits.push({ row, col: c, raw: grid[0]![0]! })
      }
    }
  } else {
    grid.forEach((line, dr) => line.forEach((value, dc) => {
      const vi = sel.value.r1 + dr
      const c = sel.value.c1 + dc
      const row = props.viewRows[vi]
      if (row !== undefined && c < props.columns.length && props.canEdit(row, c)) edits.push({ row, col: c, raw: value })
    }))
  }
  if (edits.length) emit('commit', edits)
}

/* ───────── 欄寬 ───────── */
function startResize(e: PointerEvent, col: number) {
  e.preventDefault()
  e.stopPropagation()
  const startX = e.clientX
  const startW = props.columns[col]!.width
  const key = props.columns[col]!.key
  const target = e.currentTarget as HTMLElement
  target.setPointerCapture(e.pointerId)
  const move = (ev: PointerEvent) => emit('resize', key, Math.max(48, Math.min(900, startW + ev.clientX - startX)))
  const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); focusSink() }
  target.addEventListener('pointermove', move)
  target.addEventListener('pointerup', up)
}

/* ───────── 編輯器位置 ───────── */
const sinkStyle = computed(() => {
  const top = HEAD_H + active.vi * ROW_H
  const left = offsets.value[active.col] ?? NUM_W
  const w = props.columns[active.col]?.width ?? 100
  if (!editing.value) return { top: `${top}px`, left: `${left}px`, width: `${w}px`, height: `${ROW_H}px` }
  const long = props.isLong?.(active.col) || editValue.value.length > 40 || editValue.value.includes('\n')
  return {
    top: `${top}px`,
    left: `${left}px`,
    width: `${long ? Math.max(w, 380) : Math.max(w, 160)}px`,
    height: long ? '168px' : `${ROW_H}px`
  }
})

const valueAt = (row: number, col: number) => { void props.version; return props.getValue(row, col) }
const classAt = (row: number, col: number) => { void props.version; return props.cellClass?.(row, col) }

defineExpose({
  focus: focusSink,
  moveTo,
  /** 公式列用：目前作用中的儲存格與內容 */
  active: computed(() => ({ row: activeRow.value, col: active.col, raw: activeRaw.value, editable: activeEditable.value })),
  selection: computed(() => ({ rows: props.viewRows.slice(sel.value.r1, sel.value.r2 + 1), c1: sel.value.c1, c2: sel.value.c2 })),
  editing, editValue, startEdit, commitEdit, cancelEdit
})
</script>

<template>
  <div
    ref="scroller"
    class="grid"
    @scroll.passive="onScroll"
    @mousedown="onMouseDown"
    @mousemove="onMouseMove"
    @dblclick="onDblClick"
  >
    <div class="grid__canvas" :style="{ width: `${totalWidth}px`, height: `${totalHeight}px` }">
      <!-- 表頭 -->
      <div class="grid__head" :style="{ height: `${HEAD_H}px`, width: `${totalWidth}px` }">
        <div class="grid__corner" :style="{ width: `${NUM_W}px` }">
          <span v-if="headerRow" class="grid__rownum">1</span>
        </div>
        <div
          v-for="(c, ci) in columns"
          :key="c.key"
          class="grid__hcell"
          :class="{ 'grid__hcell--on': ci >= sel.c1 && ci <= sel.c2 }"
          :style="{ width: `${c.width}px` }"
        >
          <button type="button" class="grid__hbtn" :aria-label="`${columnLetter(ci)} 欄 ${c.title} 的選項`" @mousedown.stop @click="emit('headerMenu', ci, ($event.currentTarget as HTMLElement).getBoundingClientRect())">
            <span class="grid__letter">{{ columnLetter(ci) }}<template v-if="sortCol === ci">{{ sortDir === 'asc' ? ' ↑' : ' ↓' }}</template></span>
            <span v-if="headerRow" class="grid__htitle">{{ c.title }}</span>
          </button>
          <span class="grid__resize" aria-hidden="true" @pointerdown="startResize($event, ci)" @mousedown.stop />
        </div>
      </div>

      <!-- 資料列（只畫看得到的部分） -->
      <div :style="{ height: `${range.start * ROW_H}px` }" />
      <div
        v-for="v in visible"
        :key="v.row"
        class="grid__row"
        :class="rowClass?.(v.row)"
        :style="{ width: `${totalWidth}px` }"
      >
        <button
          type="button"
          class="grid__num"
          :class="{ 'grid__num--on': v.index >= sel.r1 && v.index <= sel.r2 }"
          :style="{ width: `${NUM_W}px` }"
          tabindex="-1"
          :title="headerRow ? '展開這一列' : undefined"
          @mousedown.stop
          @click="headerRow ? emit('openRow', v.row) : moveTo(v.index, 0)"
        >
          {{ v.row + 1 }}
        </button>
        <div
          v-for="(c, ci) in columns"
          :key="c.key"
          class="grid__cell"
          :class="[
            classAt(v.row, ci),
            {
              'grid__cell--sel': inSel(v.index, ci) && multi,
              'grid__cell--right': c.align === 'right'
            }
          ]"
          :style="{ width: `${c.width}px` }"
          :data-vi="v.index"
          :data-col="ci"
        >{{ valueAt(v.row, ci) }}</div>
      </div>

      <!-- 作用中儲存格框線 -->
      <div
        v-if="viewRows.length"
        class="grid__cursor"
        :style="{
          top: `${HEAD_H + active.vi * ROW_H}px`,
          left: `${offsets[active.col]}px`,
          width: `${columns[active.col]?.width ?? 0}px`,
          height: `${ROW_H}px`
        }"
      />

      <!-- 鍵盤焦點與編輯器 -->
      <textarea
        ref="sink"
        class="grid__sink"
        :class="{ 'grid__sink--edit': editing }"
        :style="sinkStyle"
        :aria-label="activeColumn ? `${columnLetter(active.col)}${activeRow + 1}，${activeColumn.title}：${valueAt(activeRow, active.col) || '空白'}` : '試算表'"
        spellcheck="false"
        autocomplete="off"
        @keydown="onKey"
        @input="onInput"
        @compositionstart="onCompositionStart"
        @compositionend="onCompositionEnd"
        @copy="onCopy"
        @paste="onPaste"
        @blur="editing && !composing && commitEdit('none')"
      />

      <select
        v-if="choosing && activeColumn?.options"
        class="grid__choose"
        :style="{ top: `${HEAD_H + active.vi * ROW_H}px`, left: `${offsets[active.col]}px`, width: `${Math.max(activeColumn.width, 140)}px` }"
        :size="Math.min(9, activeColumn.options.length + 1)"
        aria-label="選擇"
        ref="chooser"
        @change="choose(($event.target as HTMLSelectElement).value)"
        @keydown.esc.prevent="choosing = false; focusSink()"
        @keydown.enter.prevent="choose(($event.target as HTMLSelectElement).value)"
        @blur="choosing = false"
      >
        <option v-for="o in activeColumn.options" :key="o.value" :value="o.value" :selected="valueAt(activeRow, active.col).startsWith(o.label)">{{ o.label }}</option>
      </select>
    </div>
    <p v-if="!viewRows.length" class="grid__empty">
      <slot name="empty">沒有符合的資料列</slot>
    </p>
  </div>
</template>

<style scoped>
.grid {
  position: relative; overflow: auto; height: 100%;
  background: var(--paper-hi); font-size: .88rem; line-height: 1.2;
  overscroll-behavior: contain; user-select: none;
  --line: color-mix(in srgb, var(--rule) 55%, transparent);
}
.grid__canvas { position: relative; }
.grid__head { position: sticky; top: 0; z-index: 4; display: flex; background: var(--paper); border-bottom: 1.5px solid var(--ink); }
.grid__corner { position: sticky; left: 0; z-index: 5; flex: 0 0 auto; background: var(--paper); border-right: 1px solid var(--rule); display: flex; align-items: flex-end; justify-content: center; }
.grid__corner .grid__rownum { font-size: .72rem; color: var(--pencil); padding-bottom: 6px; }
.grid__hcell { position: relative; flex: 0 0 auto; border-right: 1px solid var(--line); }
.grid__hcell--on { background: var(--red-wash); }
.grid__hbtn {
  display: flex; flex-direction: column; justify-content: center; gap: 2px; width: 100%; height: 100%;
  padding: 0 8px; border: 0; background: transparent; text-align: left; cursor: pointer; overflow: hidden;
}
.grid__hbtn:hover { background: var(--red-wash); }
.grid__letter { font-size: .7rem; color: var(--pencil); font-variant-numeric: tabular-nums; }
.grid__htitle { font-family: var(--serif); font-weight: 700; font-size: .86rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.grid__resize { position: absolute; top: 0; right: -4px; width: 8px; height: 100%; cursor: col-resize; z-index: 2; touch-action: none; }
.grid__resize:hover { background: var(--red); opacity: .4; }

.grid__row { display: flex; height: 32px; }
.grid__num {
  position: sticky; left: 0; z-index: 2; flex: 0 0 auto; height: 32px;
  border: 0; border-right: 1px solid var(--rule); border-bottom: 1px solid var(--line);
  background: var(--paper); color: var(--pencil); font-size: .74rem; font-variant-numeric: tabular-nums; cursor: pointer;
}
.grid__num:hover { color: var(--red); background: var(--red-wash); }
.grid__num--on { color: var(--ink); font-weight: 700; background: color-mix(in srgb, var(--red-wash) 60%, var(--paper)); }
.grid__cell {
  flex: 0 0 auto; height: 32px; padding: 0 8px; line-height: 31px;
  border-right: 1px solid var(--line); border-bottom: 1px solid var(--line);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: cell;
}
.grid__cell--right { text-align: right; font-variant-numeric: tabular-nums; }
.grid__cell--sel { background: var(--red-wash); }
.grid__cursor { position: absolute; z-index: 3; pointer-events: none; box-shadow: inset 0 0 0 2px var(--red); }

.grid__sink {
  position: absolute; z-index: 1; margin: 0; padding: 0 8px; border: 0; resize: none; overflow: hidden;
  opacity: 0; background: transparent; font: inherit; line-height: 31px; caret-color: transparent; outline: none;
}
.grid__sink--edit {
  z-index: 6; opacity: 1; caret-color: var(--red); background: var(--paper-hi); color: var(--ink);
  box-shadow: 0 0 0 2px var(--red), 0 12px 28px -10px rgba(0,0,0,.35); line-height: 1.55; padding: 6px 8px; overflow: auto;
  white-space: pre-wrap; user-select: text;
}
.grid__choose {
  position: absolute; z-index: 7; border: 2px solid var(--red); background: var(--paper-hi); font: inherit; font-size: .9rem;
  box-shadow: 0 12px 28px -10px rgba(0,0,0,.35);
}
.grid__choose option { padding: 4px 8px; }
.grid__empty { position: sticky; left: 0; padding: 48px 24px; color: var(--pencil); text-align: center; max-width: 100vw; }
</style>
