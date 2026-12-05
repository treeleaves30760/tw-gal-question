/**
 * 自製的試算表公式引擎（MIT，跟專案同授權）。
 *
 * 計算方式：用到才算、算過就記住；任何一格內容改變就清掉全部快取重新來過。
 * 審稿表的規模（幾千格）用這種方式最簡單也夠快，而且不會有相依圖算錯的問題。
 */
import { parseFormula, FormulaSyntaxError, type Node } from './parser'
import { FUNCTIONS, type FnCtx } from './functions'
import {
  CellError, compare, err, isError, isGrid, lift, matrix, parseLiteralNumber, scalar, toNumber, toText,
  type Grid, type Scalar, type Value
} from './values'

export type RawContent = string | number | boolean | null | undefined
export interface CellAddress { sheet: number, row: number, col: number }
export interface EngineOptions { maxRows?: number, maxColumns?: number }

interface Cell { raw: RawContent, value?: Scalar, ast?: Node, error?: CellError }
interface Sheet { name: string, cells: (Cell | undefined)[][], rows: number, cols: number }
interface Ctx { sheet: number, row: number, col: number }

function makeCell(raw: RawContent): Cell | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined
  if (typeof raw === 'number') return { raw, value: Number.isFinite(raw) ? raw : err('#NUM!') }
  if (typeof raw === 'boolean') return { raw, value: raw }
  if (raw.startsWith("'")) return { raw, value: raw.length > 1 ? raw.slice(1) : null }
  if (raw.startsWith('=') && raw.length > 1) {
    try { return { raw, ast: parseFormula(raw.slice(1)) } } catch (e) {
      if (e instanceof FormulaSyntaxError) return { raw, error: err('#ERROR!', e.message) }
      throw e
    }
  }
  const n = parseLiteralNumber(raw)
  if (n !== null) return { raw, value: n }
  const u = raw.trim().toUpperCase()
  if (u === 'TRUE' || u === 'FALSE') return { raw, value: u === 'TRUE' }
  return { raw, value: raw }
}

type Binary = (x: Scalar, y: Scalar) => Scalar
const arith = (f: (a: number, b: number) => number | CellError): Binary => (x, y) => {
  if (isError(x)) return x
  if (isError(y)) return y
  const a = toNumber(x)
  if (isError(a)) return a
  const b = toNumber(y)
  if (isError(b)) return b
  const r = f(a, b)
  return typeof r === 'number' && !Number.isFinite(r) ? err('#NUM!') : r
}
const cmp = (test: (c: number) => boolean): Binary => (x, y) => {
  if (isError(x)) return x
  if (isError(y)) return y
  return test(compare(x, y))
}
const BINARY: Record<string, Binary> = {
  '+': arith((a, b) => a + b),
  '-': arith((a, b) => a - b),
  '*': arith((a, b) => a * b),
  '/': arith((a, b) => (b === 0 ? err('#DIV/0!') : a / b)),
  '^': arith((a, b) => a ** b),
  '&': (x, y) => {
    const a = toText(x)
    if (isError(a)) return a
    const b = toText(y)
    if (isError(b)) return b
    return a + b
  },
  '=': cmp(c => c === 0),
  '<>': cmp(c => c !== 0),
  '<': cmp(c => c < 0),
  '>': cmp(c => c > 0),
  '<=': cmp(c => c <= 0),
  '>=': cmp(c => c >= 0)
}

export class FormulaEngine {
  private sheets: Sheet[] = []
  private ids = new Map<string, number>()
  private cache = new Map<string, Scalar>()
  private active = new Set<string>()
  private depth = 0
  readonly maxRows: number
  readonly maxColumns: number

  constructor(options: EngineOptions = {}) {
    this.maxRows = options.maxRows ?? 50_000
    this.maxColumns = options.maxColumns ?? 500
  }

  static buildFromSheets(sheets: Record<string, RawContent[][]>, options: EngineOptions = {}) {
    const e = new FormulaEngine(options)
    for (const [name, data] of Object.entries(sheets)) e.addSheet(name, data)
    return e
  }

  addSheet(name: string, data: RawContent[][] = []): number {
    const key = name.toLowerCase()
    if (this.ids.has(key)) throw new Error(`分頁名稱重複：${name}`)
    const id = this.sheets.length
    const sheet: Sheet = { name, cells: [], rows: 0, cols: 0 }
    this.sheets.push(sheet)
    this.ids.set(key, id)
    data.forEach((row, r) => {
      sheet.cols = Math.max(sheet.cols, row.length)
      row.forEach((v, c) => this.put(sheet, r, c, v))
    })
    sheet.rows = Math.max(sheet.rows, data.length)
    this.cache.clear()
    return id
  }

  getSheetId(name: string) { return this.ids.get(name.toLowerCase()) }
  getSheetName(id: number) { return this.sheets[id]?.name }
  getSheetDimensions(id: number) { const s = this.sheets[id]; return { rows: s?.rows ?? 0, cols: s?.cols ?? 0 } }

  private put(sheet: Sheet, r: number, c: number, raw: RawContent) {
    if (r < 0 || c < 0 || r >= this.maxRows || c >= this.maxColumns) throw new RangeError('超出試算表大小上限')
    const cell = makeCell(raw)
    const line = sheet.cells[r] ?? (sheet.cells[r] = [])
    line[c] = cell
    if (cell) { sheet.rows = Math.max(sheet.rows, r + 1); sheet.cols = Math.max(sheet.cols, c + 1) }
  }

  private cell(addr: CellAddress) { return this.sheets[addr.sheet]?.cells[addr.row]?.[addr.col] }

  setCellContents(addr: CellAddress, content: RawContent[][] | RawContent) {
    const sheet = this.sheets[addr.sheet]
    if (!sheet) throw new Error('沒有這個分頁')
    const block = Array.isArray(content) ? content : [[content]]
    block.forEach((row, i) => row.forEach((v, j) => this.put(sheet, addr.row + i, addr.col + j, v)))
    this.cache.clear()
  }

  getCellSerialized(addr: CellAddress): RawContent { return this.cell(addr)?.raw ?? null }
  doesCellHaveFormula(addr: CellAddress) { const c = this.cell(addr); return !!c && typeof c.raw === 'string' && c.raw.startsWith('=') && c.raw.length > 1 }
  getCellFormula(addr: CellAddress): string | undefined { return this.doesCellHaveFormula(addr) ? this.cell(addr)!.raw as string : undefined }

  getCellValue(addr: CellAddress): Scalar {
    if (this.depth > 0) return this.compute(addr.sheet, addr.row, addr.col)
    try {
      return this.compute(addr.sheet, addr.row, addr.col)
    } catch (e) {
      if (!(e instanceof RangeError)) throw e
      // 參照鏈太長、堆疊用完：照列順序先把公式算過一輪，鏈就會變短
      this.warm()
      try { return this.compute(addr.sheet, addr.row, addr.col) } catch (e2) {
        if (e2 instanceof RangeError) return err('#ERROR!', '公式參照的層數太深')
        throw e2
      }
    }
  }

  /** 不放進任何格子，直接算一條公式（測試與預覽用） */
  calculate(formula: string, sheet = 0, row = 0, col = 0): Scalar {
    const src = formula.startsWith('=') ? formula.slice(1) : formula
    try { return this.finish(this.evaluate(parseFormula(src), { sheet, row, col })) } catch (e) {
      if (e instanceof FormulaSyntaxError) return err('#ERROR!', e.message)
      throw e
    }
  }

  destroy() {
    this.sheets = []
    this.ids.clear()
    this.cache.clear()
  }

  private warm() {
    this.active.clear()
    this.depth = 0
    this.sheets.forEach((s, sid) => s.cells.forEach((line, r) => line?.forEach((c, col) => {
      if (!c?.ast) return
      const key = `${sid}:${r}:${col}`
      if (this.cache.has(key)) return
      try { this.compute(sid, r, col) } catch (e) {
        if (!(e instanceof RangeError)) throw e
        this.cache.set(key, err('#ERROR!', '公式參照的層數太深'))
      }
    })))
  }

  private finish(v: Value): Scalar {
    const s = scalar(v)
    return typeof s === 'number' && !Number.isFinite(s) ? err('#NUM!') : s
  }

  private compute(sid: number, row: number, col: number): Scalar {
    const sheet = this.sheets[sid]
    if (!sheet) return err('#REF!')
    const cell = sheet.cells[row]?.[col]
    if (!cell) return null
    if (cell.error) return cell.error
    if (!cell.ast) return cell.value ?? null
    const key = `${sid}:${row}:${col}`
    const hit = this.cache.get(key)
    if (hit !== undefined) return hit
    if (this.active.has(key)) return err('#CYCLE!')
    this.active.add(key)
    this.depth++
    try {
      const v = this.finish(this.evaluate(cell.ast, { sheet: sid, row, col }))
      this.cache.set(key, v)
      return v
    } finally {
      this.active.delete(key)
      this.depth--
    }
  }

  private resolve(name: string | undefined, ctx: Ctx) {
    return name === undefined ? ctx.sheet : this.ids.get(name.toLowerCase())
  }

  private range(sid: number, r1: number, c1: number, r2: number, c2: number): Grid {
    return {
      kind: 'grid',
      rows: Math.max(0, r2 - r1 + 1),
      cols: Math.max(0, c2 - c1 + 1),
      get: (r, c) => this.compute(sid, r1 + r, c1 + c),
      origin: { sheet: sid, row: r1, col: c1 }
    }
  }

  private evaluate(n: Node, ctx: Ctx): Value {
    switch (n.t) {
      case 'num': case 'str': case 'bool': return n.v
      case 'err': return err(n.v)
      case 'empty': return null
      case 'name': return err('#NAME?', `不認得「${n.name}」；文字要加雙引號，例如 "${n.name}"`)
      case 'ref': {
        const sid = this.resolve(n.sheet, ctx)
        if (sid === undefined) return err('#REF!', `找不到分頁「${n.sheet}」`)
        return this.range(sid, n.row, n.col, n.row, n.col)
      }
      case 'range': {
        const sid = this.resolve(n.sheet, ctx)
        if (sid === undefined) return err('#REF!', `找不到分頁「${n.sheet}」`)
        const s = this.sheets[sid]!
        return this.range(sid, n.r1, n.c1, n.r2 < 0 ? s.rows - 1 : n.r2, n.c2 < 0 ? s.cols - 1 : n.c2)
      }
      case 'un': return lift([this.evaluate(n.a, ctx)], (x) => {
        const v = toNumber(x)
        return isError(v) || n.op === '+' ? v : -v
      })
      case 'pct': return lift([this.evaluate(n.a, ctx)], (x) => {
        const v = toNumber(x)
        return isError(v) ? v : v / 100
      })
      case 'bin': {
        const f = BINARY[n.op]!
        return lift([this.evaluate(n.a, ctx), this.evaluate(n.b, ctx)], f)
      }
      case 'arr': return matrix(n.rows.map(r => r.map(x => scalar(this.evaluate(x, ctx)))))
      case 'fn': return this.call(n.name, n.args, ctx)
    }
  }

  private call(name: string, args: Node[], ctx: Ctx): Value {
    const def = FUNCTIONS.get(name)
    if (!def) return err('#NAME?', `沒有 ${name} 這個函數`)
    if (args.length < def.min || args.length > def.max) {
      const want = def.min === def.max ? `${def.min}` : def.max === Infinity ? `至少 ${def.min}` : `${def.min} 到 ${def.max}`
      return err('#ERROR!', `${name} 需要 ${want} 個參數，現在給了 ${args.length} 個`)
    }
    const fc: FnCtx = { row: ctx.row, col: ctx.col, evaluate: x => this.evaluate(x, ctx) }
    try {
      const out = def.lazy
        ? (def.call as (a: Node[], c: FnCtx) => Value)(args, fc)
        : (def.call as (a: Value[], c: FnCtx) => Value)(args.map(a => this.evaluate(a, ctx)), fc)
      if (typeof out === 'number' && !Number.isFinite(out)) return err('#NUM!')
      return out
    } catch (e) {
      if (e instanceof CellError) return e
      throw e
    }
  }
}

export { CellError, isError, isGrid }
export type { Scalar, Value, Grid }
