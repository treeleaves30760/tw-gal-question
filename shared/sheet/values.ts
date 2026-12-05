/**
 * 公式引擎的值與型別轉換。規則盡量跟 Excel／Google 試算表一致：
 * 空白格在算術中是 0、在文字中是空字串；文字比較不分大小寫；排序上 數字 < 文字 < 布林。
 */

export type ErrorCode = '#DIV/0!' | '#VALUE!' | '#REF!' | '#NAME?' | '#N/A' | '#NUM!' | '#NULL!' | '#CYCLE!' | '#ERROR!'

const MESSAGES: Record<ErrorCode, string> = {
  '#DIV/0!': '除以 0',
  '#VALUE!': '資料型別不對，例如拿文字做加減',
  '#REF!': '參照的分頁或儲存格不存在',
  '#NAME?': '不認得的函數或名稱',
  '#N/A': '找不到符合的值',
  '#NUM!': '數字超出可計算的範圍',
  '#NULL!': '範圍沒有交集',
  '#CYCLE!': '公式直接或間接參照到自己',
  '#ERROR!': '公式寫法有誤'
}

export class CellError {
  readonly value: ErrorCode
  readonly message: string
  constructor(value: ErrorCode, message?: string) {
    this.value = value
    this.message = message ?? MESSAGES[value]
  }
}

export const err = (code: ErrorCode, message?: string) => new CellError(code, message)
export const isError = (v: unknown): v is CellError => v instanceof CellError

export type Scalar = number | string | boolean | null | CellError

export interface Grid {
  kind: 'grid'
  rows: number
  cols: number
  get(r: number, c: number): Scalar
  /** 來自儲存格參照時，左上角在哪 */
  origin?: { sheet: number, row: number, col: number }
}
export type Value = Scalar | Grid

export const isGrid = (v: unknown): v is Grid => typeof v === 'object' && v !== null && (v as Grid).kind === 'grid'

export function matrix(rows: Scalar[][]): Grid {
  return { kind: 'grid', rows: rows.length, cols: rows[0]?.length ?? 0, get: (r, c) => rows[r]?.[c] ?? null }
}
export const asGrid = (v: Value): Grid => (isGrid(v) ? v : matrix([[v]]))

/** 取單一值：範圍取左上角 */
export function scalar(v: Value): Scalar {
  if (!isGrid(v)) return v
  return v.rows && v.cols ? v.get(0, 0) : null
}

export const MAX_ARRAY = 200_000

/** 逐格套用：參數裡有多格範圍時，對每一格各算一次（陣列運算），單格就直接算 */
export function lift(args: Value[], f: (...a: Scalar[]) => Scalar): Value {
  const safe = (vals: Scalar[]) => {
    try { return f(...vals) } catch (e) { if (e instanceof CellError) return e; throw e }
  }
  const grids = args.filter((a): a is Grid => isGrid(a) && a.rows * a.cols > 1)
  if (!grids.length) return safe(args.map(scalar))
  let rows = 0
  let cols = 0
  for (const g of grids) { rows = Math.max(rows, g.rows); cols = Math.max(cols, g.cols) }
  if (rows * cols > MAX_ARRAY) return err('#NUM!', '陣列太大')
  const out: Scalar[][] = []
  for (let r = 0; r < rows; r++) {
    const line: Scalar[] = []
    for (let c = 0; c < cols; c++) {
      const vals = args.map(a => pick(a, r, c))
      line.push(vals.includes(undefined) ? err('#N/A', '兩個範圍大小不同') : safe(vals as Scalar[]))
    }
    out.push(line)
  }
  return matrix(out)
}

function pick(a: Value, r: number, c: number): Scalar | undefined {
  if (!isGrid(a)) return a
  const rr = a.rows === 1 ? 0 : r
  const cc = a.cols === 1 ? 0 : c
  if (rr >= a.rows || cc >= a.cols) return undefined
  return a.get(rr, cc)
}

/* ───────── 日期：序號從 1899-12-30 起算，跟 Excel、Google 試算表相同 ───────── */
const EPOCH = Date.UTC(1899, 11, 30)
const DAY = 86_400_000

export const dateSerial = (y: number, m: number, d: number) => (Date.UTC(y, m - 1, d) - EPOCH) / DAY

export function parseDate(s: string): number | null {
  const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s.trim())
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null
  const time = (Number(m[4] ?? 0) * 3600 + Number(m[5] ?? 0) * 60 + Number(m[6] ?? 0)) / 86400
  return dateSerial(y, mo, d) + time
}

export function serialParts(serial: number) {
  const total = Math.round(serial * 86400)
  const days = Math.floor(total / 86400)
  const secs = total - days * 86400
  const dt = new Date(EPOCH + days * DAY)
  return {
    y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate(), wd: dt.getUTCDay(),
    H: Math.floor(secs / 3600), M: Math.floor((secs % 3600) / 60), S: secs % 60
  }
}

/* ───────── 轉換 ───────── */
const NUM_RE = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/

/** 使用者輸入的字面值：只認數字與百分比 */
export function parseLiteralNumber(s: string): number | null {
  const t = s.trim()
  if (NUM_RE.test(t)) return Number(t)
  if (t.endsWith('%') && NUM_RE.test(t.slice(0, -1).trim())) return Number(t.slice(0, -1)) / 100
  return null
}

/** 運算時把文字當數字：多認得日期 */
export function parseNumber(s: string): number | null {
  return parseLiteralNumber(s) ?? parseDate(s)
}

const short = (s: string) => (s.length > 12 ? `${s.slice(0, 12)}…` : s)

export function toNumber(v: Scalar): number | CellError {
  if (typeof v === 'number') return v
  if (v === null) return 0
  if (typeof v === 'boolean') return v ? 1 : 0
  if (v instanceof CellError) return v
  if (v === '') return err('#VALUE!', '空字串不能當數字')
  const n = parseNumber(v)
  return n === null ? err('#VALUE!', `「${short(v)}」不是數字`) : n
}

export function formatNumber(n: number): string {
  if (Number.isInteger(n)) return String(n)
  return String(Number(n.toPrecision(15)))
}

export function toText(v: Scalar): string | CellError {
  if (typeof v === 'string') return v
  if (v === null) return ''
  if (typeof v === 'number') return formatNumber(v)
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  return v
}

export function toBool(v: Scalar): boolean | CellError {
  if (typeof v === 'boolean') return v
  if (typeof v === 'number') return v !== 0
  if (v === null) return false
  if (v instanceof CellError) return v
  const u = v.toUpperCase()
  if (u === 'TRUE') return true
  if (u === 'FALSE') return false
  return err('#VALUE!', `「${short(v)}」不是 TRUE 或 FALSE`)
}

export const numEq = (a: number, b: number) => a === b || Math.abs(a - b) <= 1e-12 * Math.max(Math.abs(a), Math.abs(b))

const rank = (v: number | string | boolean) => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2)

/** 比較兩個（非錯誤）值，回傳 -1／0／1 */
export function compare(a: Scalar, b: Scalar): number {
  const fill = (x: Scalar, other: Scalar): number | string | boolean =>
    x === null ? (typeof other === 'string' ? '' : typeof other === 'boolean' ? false : 0) : x as number | string | boolean
  const x = fill(a, b)
  const y = fill(b, a)
  const rx = rank(x)
  const ry = rank(y)
  if (rx !== ry) return rx - ry < 0 ? -1 : 1
  if (typeof x === 'string') {
    const p = x.toLowerCase()
    const q = (y as string).toLowerCase()
    return p < q ? -1 : p > q ? 1 : 0
  }
  if (typeof x === 'number' && numEq(x, y as number)) return 0
  return x < y ? -1 : x > y ? 1 : 0
}

/** * 代表任意文字、? 代表一個字、~ 跳脫 */
export function wildcardRegex(pattern: string, anchored = true): RegExp {
  let src = ''
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!
    if (ch === '~' && i + 1 < pattern.length) { src += escapeRe(pattern[++i]!); continue }
    if (ch === '*') src += '[\\s\\S]*'
    else if (ch === '?') src += '[\\s\\S]'
    else src += escapeRe(ch)
  }
  return new RegExp(anchored ? `^${src}$` : src, 'iu')
}
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export const hasWildcard = (s: string) => /[*?~]/.test(s)
