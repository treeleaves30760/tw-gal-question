import { FormulaEngine, CellError } from '#shared/sheet'
import { displayAnswer, inputFields, isNumeric, type FormField, type FormSchema, type Answers } from '#shared/schema'
import { ITEM_STATUSES, statusLabel } from '#shared/status'
import { columnLetter, normalizeFormula, shiftFormulaRows } from '#shared/formula'

/* ───────── API 型別 ───────── */
export interface ApiItem {
  id: number, submissionId: number, groupKey: string, createdAt: string
  respondent: Answers, data: Answers, status: string, note: string, updatedAt: string, updatedBy: string | null
}
export interface ExtraColumn { id: string, title: string, fill?: string }
export interface ApiTab {
  id: number, kind: 'responses' | 'free', groupKey: string | null, name: string, position: number
  meta: { widths?: Record<string, number>, columns?: ExtraColumn[], hidden?: string[], rows?: number, cols?: number }
}
export interface ApiCell { tabId: number, row: string, col: string, raw: string }
export interface ApiFile { id: string, name: string, mime: string, size: number, submissionId: number, field: string | null }
export interface WorkbookData {
  form: { id: number, eventId: number, eventSlug: string, slug: string, title: string, schema: FormSchema, status: 'draft' | 'open' | 'closed' }
  tabs: ApiTab[]
  items: ApiItem[]
  cells: ApiCell[]
  files: ApiFile[]
  fetchedAt: string
}

/**
 * 一個答案放進試算表時的值：數字類題型放數字（才能加總、平均），
 * 檔案放檔名，其餘當文字。
 */
export function answerCell(field: FormField, answers: Answers, files: ApiFile[] = []): string | number | null {
  const raw = answers[field.key]
  if (isNumeric(field) && typeof raw === 'string' && raw.trim() !== '' && Number.isFinite(Number(raw))) return Number(raw)
  if (field.type === 'file') {
    const ids = Array.isArray(raw) ? raw : []
    return asText(ids.map(id => files.find(f => f.id === id)?.name ?? '（檔案）').join('、'))
  }
  return asText(displayAnswer(field, answers))
}

/* ───────── 欄位模型 ───────── */
export type ColumnKind = 'id' | 'created' | 'respondent' | 'field' | 'status' | 'note' | 'extra' | 'free'
export interface Column {
  key: string
  title: string
  kind: ColumnKind
  field?: FormField
  extra?: ExtraColumn
  width: number
  /** 下拉選單型欄位的選項（狀態、單選題型） */
  options?: { value: string, label: string }[]
}

export interface TabModel {
  tab: ApiTab
  sheetId: number
  columns: Column[]
  /** responses：每一列對應的 item（列 0 是標題列，不在這裡） */
  items: ApiItem[]
  /** 資料從第幾列開始（0-based，responses 為 1，free 為 0） */
  firstRow: number
  rowCount: number
}

const DEFAULT_WIDTH: Partial<Record<ColumnKind, number>> = { id: 64, created: 132, status: 92, note: 180, extra: 140, free: 110 }
function fieldWidth(f: FormField) {
  if (f.type === 'textarea') return 280
  if (f.type === 'select') return 150
  if (f.type === 'radio' || f.type === 'checkbox') return 96
  return 140
}

export function responseColumns(schema: FormSchema, tab: ApiTab): Column[] {
  const group = schema.groups.find(g => g.key === tab.groupKey)
  const w = tab.meta.widths ?? {}
  const cols: Column[] = [
    { key: 'id', title: '編號', kind: 'id', width: 0 },
    { key: 'created', title: '投稿時間', kind: 'created', width: 0 },
    ...inputFields(schema.respondent).map(f => ({ key: `r_${f.key}`, title: f.label, kind: 'respondent' as const, field: f, width: 0 })),
    ...inputFields(group?.fields ?? []).map(f => ({ key: `f_${f.key}`, title: f.label, kind: 'field' as const, field: f, width: 0 })),
    { key: 'status', title: '狀態', kind: 'status', width: 0, options: ITEM_STATUSES.map(s => ({ value: s.value, label: s.label })) },
    { key: 'note', title: '備註', kind: 'note', width: 0 },
    ...(tab.meta.columns ?? []).map(x => ({ key: x.id, title: x.title, kind: 'extra' as const, extra: x, width: 0 }))
  ]
  for (const c of cols) {
    c.width = w[c.key] ?? (c.field ? fieldWidth(c.field) : DEFAULT_WIDTH[c.kind] ?? 120)
    if (c.field && (c.field.type === 'select' || c.field.type === 'radio')) {
      c.options = c.field.options?.map(o => ({ value: o.value, label: o.label }))
    }
  }
  return cols
}

export function freeColumns(tab: ApiTab): Column[] {
  const n = tab.meta.cols ?? 12
  const w = tab.meta.widths ?? {}
  return Array.from({ length: n }, (_, i) => ({ key: String(i), title: '', kind: 'free' as const, width: w[String(i)] ?? 110 }))
}

export const formatTime = (iso: string) => {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 表單資料一律當文字放進公式引擎（開頭的 ' 讓「=」「007」之類的內容不會被當成公式或數字） */
function asText(s: string) { return s === '' ? null : `'${s}` }

/* ───────── 活頁簿 ───────── */
export class Workbook {
  engine: FormulaEngine
  tabs: TabModel[] = []
  data: WorkbookData

  constructor(data: WorkbookData) {
    this.data = data
    const sheets: Record<string, (string | number | null)[][]> = {}
    const names = data.tabs.map(t => t.name)
    const plans: { tab: ApiTab, columns: Column[], items: ApiItem[], firstRow: number, rows: number }[] = []

    for (const tab of data.tabs) {
      const cellsOf = new Map(data.cells.filter(c => c.tabId === tab.id).map(c => [`${c.row}:${c.col}`, c.raw]))
      if (tab.kind === 'responses') {
        const columns = responseColumns(data.form.schema, tab)
        const items = data.items.filter(i => i.groupKey === tab.groupKey)
        const grid: (string | number | null)[][] = [columns.map(c => c.title)]
        items.forEach((item, idx) => {
          const sheetRow = idx + 2 // 1-based，標題在第 1 列
          grid.push(columns.map((c) => {
            switch (c.kind) {
              case 'id': return item.id
              case 'created': return asText(formatTime(item.createdAt))
              case 'respondent': return answerCell(c.field!, item.respondent, data.files)
              case 'field': return answerCell(c.field!, item.data, data.files)
              case 'status': return statusLabel(item.status)
              case 'note': return asText(item.note)
              case 'extra': {
                const raw = cellsOf.get(`${item.id}:${c.key}`)
                if (raw !== undefined) return normalizeFormula(raw, names)
                if (c.extra?.fill) return normalizeFormula(shiftFormulaRows(c.extra.fill, 2, sheetRow), names)
                return null
              }
              default: return null
            }
          }))
        })
        sheets[tab.name] = grid
        plans.push({ tab, columns, items, firstRow: 1, rows: grid.length })
      } else {
        const columns = freeColumns(tab)
        const rows = tab.meta.rows ?? 50
        const grid: (string | number | null)[][] = Array.from({ length: rows }, () => Array(columns.length).fill(null))
        for (const [key, raw] of cellsOf) {
          const [r, c] = key.split(':').map(Number) as [number, number]
          if (r < rows && c < columns.length) grid[r]![c] = normalizeFormula(raw, names)
        }
        sheets[tab.name] = grid
        plans.push({ tab, columns, items: [], firstRow: 0, rows })
      }
    }

    this.engine = FormulaEngine.buildFromSheets(sheets, { maxRows: 20000, maxColumns: 200 })
    this.tabs = plans.map(p => ({
      tab: p.tab,
      sheetId: this.engine.getSheetId(p.tab.name)!,
      columns: p.columns,
      items: p.items,
      firstRow: p.firstRow,
      rowCount: p.rows
    }))
  }

  sheetNames() { return this.tabs.map(t => t.tab.name) }

  value(t: TabModel, row: number, col: number): string {
    const v = this.engine.getCellValue({ sheet: t.sheetId, row, col })
    return formatValue(v)
  }

  isError(t: TabModel, row: number, col: number): boolean {
    return this.engine.getCellValue({ sheet: t.sheetId, row, col }) instanceof CellError
  }

  errorMessage(t: TabModel, row: number, col: number): string {
    const v = this.engine.getCellValue({ sheet: t.sheetId, row, col })
    return v instanceof CellError ? `${v.value} ${v.message}` : ''
  }

  /** 編輯時看到的原始內容：公式顯示公式，資料顯示文字 */
  raw(t: TabModel, row: number, col: number): string {
    const addr = { sheet: t.sheetId, row, col }
    const formula = this.engine.getCellFormula(addr)
    if (formula) return formula
    const v = this.engine.getCellSerialized(addr)
    if (v === null || v === undefined) return ''
    return String(v).replace(/^'/, '')
  }

  /** 該欄這一列的內容是不是「整欄公式」推出來的（而不是自己打的） */
  isFilled(t: TabModel, row: number, col: number): boolean {
    const c = t.columns[col]
    if (!c || c.kind !== 'extra' || !c.extra?.fill) return false
    const item = t.items[row - t.firstRow]
    if (!item) return false
    return !this.data.cells.some(x => x.tabId === t.tab.id && x.row === String(item.id) && x.col === c.key)
  }

  set(t: TabModel, row: number, col: number, content: string | number | null) {
    let v = content
    if (typeof v === 'string') v = v.startsWith('=') ? normalizeFormula(v, this.sheetNames()) : v
    this.engine.setCellContents({ sheet: t.sheetId, row, col }, [[v]])
  }

  setText(t: TabModel, row: number, col: number, text: string) {
    this.engine.setCellContents({ sheet: t.sheetId, row, col }, [[asText(text)]])
  }

  address(t: TabModel, row: number, col: number) {
    return `${columnLetter(col)}${row + 1}`
  }

  destroy() { this.engine.destroy() }
}

export function formatValue(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (v instanceof CellError) return v.value
  if (typeof v === 'number') {
    if (Number.isInteger(v)) return String(v)
    return String(Number(v.toPrecision(10)))
  }
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  return String(v)
}
