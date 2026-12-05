/**
 * 內建函數。名稱與行為對齊 Excel／Google 試算表；只收審稿、統計時用得到的常用函數。
 * 實作裡用 throw CellError 表示錯誤，由引擎接住變成儲存格的錯誤值。
 */
import type { Node } from './parser'
import {
  CellError, asGrid, compare, dateSerial, err, formatNumber, hasWildcard, isError, isGrid, lift, matrix,
  numEq, parseDate, parseNumber, scalar, serialParts, toBool, toNumber, toText, wildcardRegex,
  type Grid, type Scalar, type Value
} from './values'

export interface FnCtx {
  evaluate(n: Node): Value
  row: number
  col: number
}
export interface FnDef {
  min: number
  max: number
  lazy?: boolean
  call: (args: never[], c: FnCtx) => Value
}

export const FUNCTIONS = new Map<string, FnDef>()
const INF = Infinity

function reg(names: string, min: number, max: number, call: (a: Value[], c: FnCtx) => Value) {
  for (const n of names.split(' ')) FUNCTIONS.set(n, { min, max, call: call as FnDef['call'] })
}
function regLazy(names: string, min: number, max: number, call: (a: Node[], c: FnCtx) => Value) {
  for (const n of names.split(' ')) FUNCTIONS.set(n, { min, max, lazy: true, call: call as FnDef['call'] })
}
/** 逐格函數：給範圍就回傳同樣大小的陣列，例如 SUMPRODUCT(LEN(H2:H99)) */
function regElem(names: string, min: number, max: number, call: (...a: Scalar[]) => Scalar) {
  reg(names, min, max, a => lift(a, call))
}

/* ───────── 取參數 ───────── */
const num = (v: Value | undefined): number => { const n = toNumber(v === undefined ? null : scalar(v)); if (isError(n)) throw n; return n }
const str = (v: Value | undefined): string => { const s = toText(v === undefined ? null : scalar(v)); if (isError(s)) throw s; return s }
const bool = (v: Value | undefined): boolean => { const b = toBool(v === undefined ? null : scalar(v)); if (isError(b)) throw b; return b }
const int = (v: Value | undefined) => Math.trunc(num(v))
const opt = <T>(v: Value | undefined, f: (x: Value) => T, d: T): T => (v === undefined || v === null ? d : f(v))
const chars = (s: string) => Array.from(s)

function* cells(g: Grid): Generator<Scalar> {
  for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) yield g.get(r, c)
}

/** 數字清單：範圍內只取數字（文字、空白略過），直接寫的參數會轉成數字 */
function numbers(args: Value[]): number[] {
  const out: number[] = []
  for (const a of args) {
    if (isGrid(a)) {
      for (const v of cells(a)) {
        if (isError(v)) throw v
        if (typeof v === 'number') out.push(v)
      }
    } else if (a !== null) {
      out.push(num(a))
    }
  }
  return out
}

/** 一維清單（MATCH、XLOOKUP 用） */
function vector(v: Value): { n: number, get: (i: number) => Scalar, horizontal: boolean } {
  const g = asGrid(v)
  if (g.rows === 1) return { n: g.cols, get: i => g.get(0, i), horizontal: true }
  if (g.cols === 1) return { n: g.rows, get: i => g.get(i, 0), horizontal: false }
  throw err('#N/A', '查找範圍要是單一欄或單一列')
}

function sub(g: Grid, r0: number, c0: number, rows: number, cols: number): Grid {
  return {
    kind: 'grid', rows, cols, get: (r, c) => g.get(r0 + r, c0 + c),
    origin: g.origin ? { sheet: g.origin.sheet, row: g.origin.row + r0, col: g.origin.col + c0 } : undefined
  }
}

/* ───────── 條件（COUNTIF 等） ───────── */
const isBlank = (v: Scalar) => v === null || v === ''

export function criterion(c: Scalar): (v: Scalar) => boolean {
  if (isError(c)) throw c
  if (typeof c === 'number') return v => (typeof v === 'number' && numEq(v, c)) || (typeof v === 'string' && parseNumber(v) === c)
  if (typeof c === 'boolean') return v => v === c
  if (c === null) return isBlank
  const m = /^(<=|>=|<>|=|<|>)?([\s\S]*)$/.exec(c)!
  const op = m[1] ?? '='
  const rhs = m[2]!
  if (rhs === '') {
    if (op === '=') return isBlank
    if (op === '<>') return v => !isBlank(v)
    return () => false
  }
  const n = parseNumber(rhs)
  if (n !== null) {
    const test = (x: number) => {
      switch (op) {
        case '=': return numEq(x, n)
        case '<>': return !numEq(x, n)
        case '<': return x < n
        case '>': return x > n
        case '<=': return x <= n || numEq(x, n)
        default: return x >= n || numEq(x, n)
      }
    }
    return (v) => {
      const x = typeof v === 'number' ? v : typeof v === 'string' ? parseNumber(v) : null
      if (x === null) return op === '<>'
      return test(x)
    }
  }
  const u = rhs.toUpperCase()
  if ((u === 'TRUE' || u === 'FALSE') && (op === '=' || op === '<>')) {
    const b = u === 'TRUE'
    return v => (op === '=' ? v === b : v !== b)
  }
  if (op === '=' || op === '<>') {
    const re = hasWildcard(rhs) ? wildcardRegex(rhs) : null
    const low = rhs.toLowerCase()
    const eq = (v: Scalar) => typeof v === 'string' && (re ? re.test(v) : v.toLowerCase() === low)
    return op === '=' ? eq : v => !eq(v)
  }
  return (v) => {
    if (typeof v !== 'string') return false
    const k = compare(v, rhs)
    return op === '<' ? k < 0 : op === '>' ? k > 0 : op === '<=' ? k <= 0 : k >= 0
  }
}

/** 多組 範圍／條件，回傳符合的格子位置 */
function matches(pairs: Value[]): { rows: number, cols: number, hit: boolean[] } {
  if (pairs.length % 2) throw err('#N/A', '範圍與條件要成對')
  const first = asGrid(pairs[0]!)
  const rows = first.rows
  const cols = first.cols
  const hit: boolean[] = Array(rows * cols).fill(true)
  for (let p = 0; p < pairs.length; p += 2) {
    const g = asGrid(pairs[p]!)
    if (g.rows !== rows || g.cols !== cols) throw err('#VALUE!', '每個條件範圍的大小要一樣')
    const test = criterion(scalar(pairs[p + 1]!))
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c
      if (hit[i] && !test(g.get(r, c))) hit[i] = false
    }
  }
  return { rows, cols, hit }
}
function pickNumbers(target: Value, m: { rows: number, cols: number, hit: boolean[] }): number[] {
  const g = asGrid(target)
  const out: number[] = []
  m.hit.forEach((h, i) => {
    if (!h) return
    const v = g.get(Math.floor(i / m.cols), i % m.cols)
    if (isError(v)) throw v
    if (typeof v === 'number') out.push(v)
  })
  return out
}
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0)
const mean = (xs: number[]) => { if (!xs.length) throw err('#DIV/0!', '沒有可以平均的數字'); return sum(xs) / xs.length }
const minOf = (xs: number[]) => xs.reduce((m, x) => (x < m ? x : m), xs.length ? xs[0]! : 0)
const maxOf = (xs: number[]) => xs.reduce((m, x) => (x > m ? x : m), xs.length ? xs[0]! : 0)

/* ───────── 數學與統計 ───────── */
reg('SUM', 1, INF, a => sum(numbers(a)))
reg('PRODUCT', 1, INF, (a) => { const xs = numbers(a); return xs.length ? xs.reduce((p, x) => p * x, 1) : 0 })
reg('AVERAGE', 1, INF, a => mean(numbers(a)))
reg('MIN', 1, INF, a => minOf(numbers(a)))
reg('MAX', 1, INF, a => maxOf(numbers(a)))
reg('MEDIAN', 1, INF, (a) => {
  const xs = numbers(a).sort((x, y) => x - y)
  if (!xs.length) throw err('#NUM!', '沒有數字')
  const h = xs.length >> 1
  return xs.length % 2 ? xs[h]! : (xs[h - 1]! + xs[h]!) / 2
})
function variance(xs: number[], sample: boolean) {
  if (xs.length < (sample ? 2 : 1)) throw err('#DIV/0!', '數字不夠多')
  const m = sum(xs) / xs.length
  return sum(xs.map(x => (x - m) ** 2)) / (xs.length - (sample ? 1 : 0))
}
reg('VAR VAR.S', 1, INF, a => variance(numbers(a), true))
reg('VARP VAR.P', 1, INF, a => variance(numbers(a), false))
reg('STDEV STDEV.S', 1, INF, a => Math.sqrt(variance(numbers(a), true)))
reg('STDEVP STDEV.P', 1, INF, a => Math.sqrt(variance(numbers(a), false)))
reg('LARGE', 2, 2, (a) => {
  const xs = numbers([a[0]!]).sort((x, y) => y - x)
  const k = int(a[1])
  if (k < 1 || k > xs.length) throw err('#NUM!', '名次超出範圍')
  return xs[k - 1]!
})
reg('SMALL', 2, 2, (a) => {
  const xs = numbers([a[0]!]).sort((x, y) => x - y)
  const k = int(a[1])
  if (k < 1 || k > xs.length) throw err('#NUM!', '名次超出範圍')
  return xs[k - 1]!
})
reg('RANK RANK.EQ', 2, 3, (a) => {
  const x = num(a[0])
  const xs = numbers([a[1]!])
  const asc = opt(a[2], v => num(v) !== 0, false)
  if (!xs.some(y => numEq(x, y))) throw err('#N/A', '數字不在範圍裡')
  return 1 + xs.filter(y => (asc ? y < x : y > x) && !numEq(x, y)).length
})
reg('SUMPRODUCT', 1, INF, (a) => {
  const gs = a.map(asGrid)
  const { rows, cols } = gs[0]!
  if (gs.some(g => g.rows !== rows || g.cols !== cols)) throw err('#VALUE!', '每個範圍的大小要一樣')
  let total = 0
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    let p = 1
    for (const g of gs) {
      const v = g.get(r, c)
      if (isError(v)) throw v
      p *= typeof v === 'number' ? v : 0
    }
    total += p
  }
  return total
})

function roundTo(x: number, d: number, mode: 'half' | 'up' | 'down') {
  const p = 10 ** Math.abs(d)
  const y = Number((d >= 0 ? Math.abs(x) * p : Math.abs(x) / p).toPrecision(15))
  const r = mode === 'half' ? Math.round(y) : mode === 'up' ? Math.ceil(y) : Math.floor(y)
  return Math.sign(x) * (d >= 0 ? r / p : r * p)
}
regElem('ROUND', 1, 2, (x, d) => roundTo(num(x), opt(d, int, 0), 'half'))
regElem('ROUNDUP', 1, 2, (x, d) => roundTo(num(x), opt(d, int, 0), 'up'))
regElem('ROUNDDOWN TRUNC', 1, 2, (x, d) => roundTo(num(x), opt(d, int, 0), 'down'))
regElem('INT', 1, 1, x => Math.floor(num(x)))
regElem('ABS', 1, 1, x => Math.abs(num(x)))
regElem('SIGN', 1, 1, x => Math.sign(num(x)))
regElem('MOD', 2, 2, (x, y) => {
  const n = num(x)
  const d = num(y)
  if (d === 0) throw err('#DIV/0!')
  return n - d * Math.floor(n / d)
})
regElem('QUOTIENT', 2, 2, (x, y) => { const d = num(y); if (d === 0) throw err('#DIV/0!'); return Math.trunc(num(x) / d) })
regElem('POWER', 2, 2, (x, y) => num(x) ** num(y))
regElem('SQRT', 1, 1, (x) => { const n = num(x); if (n < 0) throw err('#NUM!', '負數不能開根號'); return Math.sqrt(n) })
regElem('EXP', 1, 1, x => Math.exp(num(x)))
regElem('LN', 1, 1, (x) => { const n = num(x); if (n <= 0) throw err('#NUM!'); return Math.log(n) })
regElem('LOG10', 1, 1, (x) => { const n = num(x); if (n <= 0) throw err('#NUM!'); return Math.log10(n) })
regElem('LOG', 1, 2, (x, b) => { const n = num(x); const base = opt(b, num, 10); if (n <= 0 || base <= 0 || base === 1) throw err('#NUM!'); return Math.log(n) / Math.log(base) })
const step = (mode: 'ceil' | 'floor') => (x: Scalar, s?: Scalar) => {
  const n = num(x)
  const sig = opt(s, num, 1)
  if (sig === 0) return 0
  const q = Number((n / sig).toPrecision(15))
  return (mode === 'ceil' ? Math.ceil(q) : Math.floor(q)) * sig
}
regElem('CEILING', 1, 2, step('ceil'))
regElem('FLOOR', 1, 2, step('floor'))
reg('PI', 0, 0, () => Math.PI)
reg('RAND', 0, 0, () => Math.random())
regElem('RANDBETWEEN', 2, 2, (lo, hi) => { const a = Math.ceil(num(lo)); const b = Math.floor(num(hi)); if (a > b) throw err('#NUM!'); return a + Math.floor(Math.random() * (b - a + 1)) })

/* ───────── 計數與條件彙總 ───────── */
reg('COUNT', 1, INF, (a) => {
  let k = 0
  for (const x of a) {
    if (isGrid(x)) { for (const v of cells(x)) if (typeof v === 'number') k++ }
    else if (typeof x === 'number' || typeof x === 'boolean' || (typeof x === 'string' && parseNumber(x) !== null)) k++
  }
  return k
})
reg('COUNTA', 1, INF, (a) => {
  let k = 0
  for (const x of a) {
    if (isGrid(x)) { for (const v of cells(x)) if (v !== null) k++ }
    else if (x !== null) k++
  }
  return k
})
reg('COUNTBLANK', 1, 1, (a) => { let k = 0; for (const v of cells(asGrid(a[0]!))) if (isBlank(v)) k++; return k })
reg('COUNTUNIQUE', 1, INF, (a) => {
  const seen = new Set<string>()
  for (const x of a) for (const v of cells(asGrid(x))) {
    if (isBlank(v)) continue
    seen.add(isError(v) ? `e:${v.value}` : `${typeof v}:${String(v)}`)
  }
  return seen.size
})
reg('COUNTIF', 2, 2, a => matches(a).hit.filter(Boolean).length)
reg('COUNTIFS', 2, INF, a => matches(a).hit.filter(Boolean).length)
reg('SUMIF', 2, 3, a => sum(pickNumbers(a[2] ?? a[0]!, matches([a[0]!, a[1]!]))))
reg('SUMIFS', 3, INF, a => sum(pickNumbers(a[0]!, matches(a.slice(1)))))
reg('AVERAGEIF', 2, 3, a => mean(pickNumbers(a[2] ?? a[0]!, matches([a[0]!, a[1]!]))))
reg('AVERAGEIFS', 3, INF, a => mean(pickNumbers(a[0]!, matches(a.slice(1)))))
reg('MINIFS', 3, INF, a => minOf(pickNumbers(a[0]!, matches(a.slice(1)))))
reg('MAXIFS', 3, INF, a => maxOf(pickNumbers(a[0]!, matches(a.slice(1)))))

/* ───────── 邏輯 ───────── */
regLazy('IF', 1, 3, (a, c) => {
  const cond = c.evaluate(a[0]!)
  const yes = () => (a[1] ? c.evaluate(a[1]) : true)
  const no = () => (a[2] ? c.evaluate(a[2]) : false)
  if (isGrid(cond) && cond.rows * cond.cols > 1) return lift([cond, yes(), no()], (x, y, z) => (bool(x) ? y : z))
  return bool(cond) ? yes() : no()
})
regLazy('IFS', 2, INF, (a, c) => {
  if (a.length % 2) throw err('#N/A', '條件與結果要成對')
  for (let i = 0; i < a.length; i += 2) if (bool(c.evaluate(a[i]!))) return c.evaluate(a[i + 1]!)
  throw err('#N/A', '沒有任何條件成立')
})
const catcher = (only?: string) => (a: Node[], c: FnCtx): Value => {
  const v = c.evaluate(a[0]!)
  const bad = (x: Scalar) => isError(x) && (!only || x.value === only)
  if (isGrid(v) && v.rows * v.cols > 1) {
    const alt = a[1] ? c.evaluate(a[1]) : ''
    return lift([v, alt], (x, y) => (bad(x) ? y : x))
  }
  return bad(scalar(v)) ? (a[1] ? c.evaluate(a[1]) : '') : v
}
regLazy('IFERROR', 1, 2, catcher())
regLazy('IFNA', 2, 2, catcher('#N/A'))
regLazy('SWITCH', 3, INF, (a, c) => {
  const v = scalar(c.evaluate(a[0]!))
  if (isError(v)) throw v
  let i = 1
  for (; i + 1 < a.length; i += 2) {
    const k = scalar(c.evaluate(a[i]!))
    if (!isError(k) && compare(v, k) === 0 && typeof v === typeof k) return c.evaluate(a[i + 1]!)
  }
  if (i < a.length) return c.evaluate(a[i]!)
  throw err('#N/A', '沒有符合的選項')
})
regLazy('CHOOSE', 2, INF, (a, c) => {
  const i = int(c.evaluate(a[0]!))
  if (i < 1 || i >= a.length) throw err('#VALUE!', '編號超出選項數')
  return c.evaluate(a[i]!)
})
function bools(a: Value[]): boolean[] {
  const out: boolean[] = []
  for (const x of a) {
    if (isGrid(x)) {
      for (const v of cells(x)) {
        if (isError(v)) throw v
        if (typeof v === 'boolean') out.push(v)
        else if (typeof v === 'number') out.push(v !== 0)
      }
    } else if (x !== null) out.push(bool(x))
  }
  if (!out.length) throw err('#VALUE!', '沒有可以判斷的值')
  return out
}
reg('AND', 1, INF, a => bools(a).every(Boolean))
reg('OR', 1, INF, a => bools(a).some(Boolean))
reg('XOR', 1, INF, a => bools(a).filter(Boolean).length % 2 === 1)
regElem('NOT', 1, 1, x => !bool(x))
reg('TRUE', 0, 0, () => true)
reg('FALSE', 0, 0, () => false)

/* ───────── 文字 ───────── */
regElem('LEN', 1, 1, x => chars(str(x)).length)
regElem('LEFT', 1, 2, (x, n) => { const k = opt(n, int, 1); if (k < 0) throw err('#VALUE!'); return chars(str(x)).slice(0, k).join('') })
regElem('RIGHT', 1, 2, (x, n) => { const k = opt(n, int, 1); if (k < 0) throw err('#VALUE!'); return k ? chars(str(x)).slice(-k).join('') : '' })
regElem('MID', 3, 3, (x, s, n) => {
  const start = int(s)
  const k = int(n)
  if (start < 1 || k < 0) throw err('#VALUE!')
  return chars(str(x)).slice(start - 1, start - 1 + k).join('')
})
regElem('TRIM', 1, 1, x => str(x).replace(/^[\s　]+|[\s　]+$/g, '').replace(/ {2,}/g, ' '))
regElem('CLEAN', 1, 1, x => str(x).replace(/\p{Cc}/gu, ''))
regElem('UPPER', 1, 1, x => str(x).toUpperCase())
regElem('LOWER', 1, 1, x => str(x).toLowerCase())
regElem('PROPER', 1, 1, x => str(x).toLowerCase().replace(/(^|[^\p{L}\p{N}'])(\p{L})/gu, (_m, p: string, ch: string) => p + ch.toUpperCase()))
regElem('SUBSTITUTE', 3, 4, (x, o, n, k) => {
  const s = str(x)
  const from = str(o)
  const to = str(n)
  if (!from) return s
  if (k === undefined || k === null) return s.split(from).join(to)
  const nth = int(k)
  if (nth < 1) throw err('#VALUE!')
  let idx = -1
  for (let i = 0; i < nth; i++) { idx = s.indexOf(from, idx + 1); if (idx < 0) return s }
  return s.slice(0, idx) + to + s.slice(idx + from.length)
})
regElem('REPLACE', 4, 4, (x, s, n, w) => {
  const cs = chars(str(x))
  const start = int(s)
  const k = int(n)
  if (start < 1 || k < 0) throw err('#VALUE!')
  cs.splice(start - 1, k, str(w))
  return cs.join('')
})
function findAt(hay: string, start: number, finder: (s: string) => number) {
  const cs = chars(hay)
  if (start < 1 || start > cs.length + 1) throw err('#VALUE!', '起始位置超出文字長度')
  const offset = cs.slice(0, start - 1).join('').length
  const i = finder(hay.slice(offset))
  if (i < 0) throw err('#VALUE!', '找不到這段文字')
  return chars(hay.slice(0, offset + i)).length + 1
}
regElem('FIND', 2, 3, (f, h, s) => { const needle = str(f); return findAt(str(h), opt(s, int, 1), x => x.indexOf(needle)) })
regElem('SEARCH', 2, 3, (f, h, s) => {
  const needle = str(f)
  const re = wildcardRegex(needle, false)
  return findAt(str(h), opt(s, int, 1), x => x.search(re))
})
regElem('REPT', 2, 2, (x, n) => {
  const s = str(x)
  const k = int(n)
  if (k < 0 || s.length * k > 32767) throw err('#VALUE!', '結果太長')
  return s.repeat(k)
})
regElem('EXACT', 2, 2, (x, y) => str(x) === str(y))
regElem('VALUE', 1, 1, (x) => {
  if (typeof x === 'number') return x
  const n = parseNumber(str(x))
  if (n === null) throw err('#VALUE!', '不是數字')
  return n
})
regElem('T', 1, 1, x => (typeof x === 'string' ? x : ''))
regElem('N', 1, 1, x => (typeof x === 'number' ? x : typeof x === 'boolean' ? Number(x) : 0))
regElem('CHAR UNICHAR', 1, 1, (x) => { const n = int(x); if (n < 1 || n > 0x10FFFF) throw err('#VALUE!'); return String.fromCodePoint(n) })
regElem('CODE UNICODE', 1, 1, (x) => { const s = str(x); if (!s) throw err('#VALUE!'); return s.codePointAt(0)! })
function flatText(a: Value[], skipEmpty: boolean): string[] {
  const out: string[] = []
  for (const x of a) for (const v of cells(asGrid(x))) {
    const s = toText(v)
    if (isError(s)) throw s
    if (skipEmpty && s === '') continue
    out.push(s)
  }
  return out
}
reg('CONCAT CONCATENATE', 1, INF, a => flatText(a, false).join(''))
reg('TEXTJOIN', 3, INF, a => flatText(a.slice(2), bool(a[1])).join(str(a[0])))
function regex(pattern: string) {
  try { return new RegExp(pattern, 'u') } catch {
    try { return new RegExp(pattern) } catch { throw err('#VALUE!', '規則運算式寫法有誤') }
  }
}
regElem('REGEXMATCH', 2, 2, (x, p) => regex(str(p)).test(str(x)))
regElem('REGEXEXTRACT', 2, 2, (x, p) => {
  const m = regex(str(p)).exec(str(x))
  if (!m) throw err('#N/A', '沒有符合的內容')
  return m[1] ?? m[0]
})
regElem('REGEXREPLACE', 3, 3, (x, p, r) => {
  const re = regex(str(p))
  return str(x).replace(new RegExp(re.source, `${re.flags}g`), str(r))
})

/* ───────── TEXT 格式化 ───────── */
const WEEK = ['日', '一', '二', '三', '四', '五', '六']
const pad = (n: number, w = 2) => String(n).padStart(w, '0')
const stripLiterals = (f: string) => f.replace(/"[^"]*"/g, '')
const isDateFormat = (f: string) => /[ydhs]/i.test(stripLiterals(f)) || /^\s*m+\s*$/i.test(stripLiterals(f))

function formatDate(serial: number, fmt: string) {
  const p = serialParts(serial)
  const toks = fmt.match(/"[^"]*"|yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|[\s\S]/gi) ?? []
  return toks.map((tok, i) => {
    if (tok.startsWith('"')) return tok.slice(1, -1)
    const t = tok.toLowerCase()
    const minute = () => toks.slice(0, i).reverse().find(x => /^[hdmys]+$/i.test(x))?.[0]?.toLowerCase() === 'h'
      || toks.slice(i + 1).find(x => /^[hdmys]+$/i.test(x))?.[0]?.toLowerCase() === 's'
    switch (t) {
      case 'yyyy': return String(p.y)
      case 'yy': return pad(p.y % 100)
      case 'mmmm': case 'mmm': return `${p.m}月`
      case 'mm': return minute() ? pad(p.M) : pad(p.m)
      case 'm': return minute() ? String(p.M) : String(p.m)
      case 'dddd': return `星期${WEEK[p.wd]}`
      case 'ddd': return `週${WEEK[p.wd]}`
      case 'dd': return pad(p.d)
      case 'd': return String(p.d)
      case 'hh': return pad(p.H)
      case 'h': return String(p.H)
      case 'ss': return pad(p.S)
      case 's': return String(p.S)
      default: return tok
    }
  }).join('')
}

function formatNum(value: number, fmt: string) {
  const sections = fmt.split(';')
  let f = sections[0]!
  let n = value
  let sign = n < 0 ? '-' : ''
  if (n < 0 && sections[1] !== undefined) { f = sections[1]; n = -n; sign = '' }
  else if (n === 0 && sections[2] !== undefined) f = sections[2]
  n = Math.abs(n)
  const m = /[#0?][#0?,]*(\.[#0?]*)?|\.[#0?]+/.exec(f)
  if (!m) return f.replace(/"/g, '')
  if (stripLiterals(f).includes('%')) n *= 100
  const pattern = m[0]
  const dot = pattern.indexOf('.')
  const dec = dot < 0 ? 0 : pattern.length - dot - 1
  let [ip, fp] = roundTo(n, dec, 'half').toFixed(dec).split('.') as [string, string | undefined]
  const minInt = (dot < 0 ? pattern : pattern.slice(0, dot)).replace(/[^0]/g, '').length
  if (minInt === 0 && ip === '0') ip = ''
  ip = ip.padStart(minInt, '0')
  if (pattern.includes(',')) ip = ip.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const body = ip + (fp !== undefined ? `.${fp}` : '')
  return sign + (f.slice(0, m.index) + body + f.slice(m.index + pattern.length)).replace(/"/g, '')
}

regElem('TEXT', 2, 2, (v, f) => {
  if (isError(v)) throw v
  const fmt = str(f)
  if (fmt === '@') return str(v)
  const n = typeof v === 'number' ? v : typeof v === 'boolean' ? null : v === null ? 0 : parseNumber(v)
  if (n === null) return str(v)
  return isDateFormat(fmt) ? formatDate(n, fmt) : formatNum(n, fmt)
})

/* ───────── 查找 ───────── */
function looseEquals(v: Scalar, key: Scalar, wildcard = true): boolean {
  if (typeof key === 'string') {
    if (typeof v !== 'string') return false
    return wildcard && hasWildcard(key) ? wildcardRegex(key).test(v) : v.toLowerCase() === key.toLowerCase()
  }
  if (typeof key === 'number') return typeof v === 'number' && numEq(v, key)
  if (typeof key === 'boolean') return v === key
  return isBlank(v)
}
function exactIndex(n: number, get: (i: number) => Scalar, key: Scalar, fromEnd = false, wildcard = true) {
  for (let k = 0; k < n; k++) {
    const i = fromEnd ? n - 1 - k : k
    if (looseEquals(get(i), key, wildcard)) return i
  }
  return -1
}
/** 已排序清單：找最後一個 ≤ key（desc 時找最後一個 ≥ key） */
function sortedIndex(n: number, get: (i: number) => Scalar, key: Scalar, desc = false) {
  let best = -1
  for (let i = 0; i < n; i++) {
    const v = get(i)
    if (v === null || isError(v) || typeof v !== typeof key) continue
    const c = compare(v, key)
    if (desc ? c >= 0 : c <= 0) best = i
    else break
  }
  return best
}
const lookupKey = (v: Value) => { const k = scalar(v); if (isError(k)) throw k; return k }
const notFound = () => err('#N/A', '找不到符合的值')

reg('VLOOKUP', 3, 4, (a) => {
  const key = lookupKey(a[0]!)
  const g = asGrid(a[1]!)
  const idx = int(a[2])
  if (idx < 1) throw err('#VALUE!', '欄號從 1 開始')
  if (idx > g.cols) throw err('#REF!', '欄號超出範圍')
  const approx = opt(a[3], bool, true)
  const r = approx ? sortedIndex(g.rows, i => g.get(i, 0), key) : exactIndex(g.rows, i => g.get(i, 0), key)
  if (r < 0) throw notFound()
  return g.get(r, idx - 1)
})
reg('HLOOKUP', 3, 4, (a) => {
  const key = lookupKey(a[0]!)
  const g = asGrid(a[1]!)
  const idx = int(a[2])
  if (idx < 1) throw err('#VALUE!', '列號從 1 開始')
  if (idx > g.rows) throw err('#REF!', '列號超出範圍')
  const approx = opt(a[3], bool, true)
  const c = approx ? sortedIndex(g.cols, i => g.get(0, i), key) : exactIndex(g.cols, i => g.get(0, i), key)
  if (c < 0) throw notFound()
  return g.get(idx - 1, c)
})
reg('MATCH', 2, 3, (a) => {
  const key = lookupKey(a[0]!)
  const v = vector(a[1]!)
  const type = opt(a[2], int, 1)
  const i = type === 0 ? exactIndex(v.n, v.get, key) : sortedIndex(v.n, v.get, key, type < 0)
  if (i < 0) throw notFound()
  return i + 1
})
reg('INDEX', 2, 3, (a) => {
  const g = asGrid(a[0]!)
  let r = opt(a[1], int, 0)
  let c = opt(a[2], int, 0)
  if (a[2] === undefined && g.rows === 1 && g.cols > 1) { c = r; r = 1 }
  if (r < 0 || c < 0) throw err('#VALUE!')
  if (r > g.rows || c > g.cols) throw err('#REF!', '超出範圍')
  if (r === 0 && c === 0) return g
  if (r === 0) return sub(g, 0, c - 1, g.rows, 1)
  if (c === 0) return g.cols === 1 ? g.get(r - 1, 0) : sub(g, r - 1, 0, 1, g.cols)
  return g.get(r - 1, c - 1)
})
reg('XLOOKUP', 3, 6, (a) => {
  const key = lookupKey(a[0]!)
  const v = vector(a[1]!)
  const ret = asGrid(a[2]!)
  const mode = opt(a[4], int, 0)
  const fromEnd = opt(a[5], int, 1) < 0
  let i = -1
  if (mode === 0 || mode === 2) {
    i = exactIndex(v.n, v.get, key, fromEnd, mode === 2)
  } else {
    // -1：完全相符或下一個較小；1：完全相符或下一個較大
    let best = -1
    for (let k = 0; k < v.n; k++) {
      const x = v.get(k)
      if (x === null || isError(x) || typeof x !== typeof key) continue
      const c = compare(x, key)
      if (c === 0) { best = k; break }
      if (mode < 0 ? c < 0 : c > 0) {
        if (best < 0 || (mode < 0 ? compare(x, v.get(best)) > 0 : compare(x, v.get(best)) < 0)) best = k
      }
    }
    i = best
  }
  if (i < 0) {
    if (a[3] !== undefined) return a[3]
    throw notFound()
  }
  if (v.horizontal) return ret.rows === 1 ? ret.get(0, i) : sub(ret, 0, i, ret.rows, 1)
  return ret.cols === 1 ? ret.get(i, 0) : sub(ret, i, 0, 1, ret.cols)
})
regLazy('ROW', 0, 1, (a, c) => {
  const n = a[0]
  if (!n || n.t === 'empty') return c.row + 1
  if (n.t === 'ref') return n.row + 1
  if (n.t === 'range') return n.r1 + 1
  const v = c.evaluate(n)
  if (isGrid(v) && v.origin) return v.origin.row + 1
  throw err('#VALUE!', 'ROW 要接儲存格位置')
})
regLazy('COLUMN', 0, 1, (a, c) => {
  const n = a[0]
  if (!n || n.t === 'empty') return c.col + 1
  if (n.t === 'ref') return n.col + 1
  if (n.t === 'range') return n.c1 + 1
  const v = c.evaluate(n)
  if (isGrid(v) && v.origin) return v.origin.col + 1
  throw err('#VALUE!', 'COLUMN 要接儲存格位置')
})
reg('ROWS', 1, 1, a => asGrid(a[0]!).rows)
reg('COLUMNS', 1, 1, a => asGrid(a[0]!).cols)

const rowKey = (g: Grid, r: number) => {
  const parts: string[] = []
  for (let c = 0; c < g.cols; c++) {
    const v = g.get(r, c)
    parts.push(isError(v) ? `e:${v.value}` : `${typeof v}:${typeof v === 'string' ? v.toLowerCase() : String(v)}`)
  }
  return parts.join('\u0000')
}
const rowsOf = (g: Grid, keep: number[]) => matrix(keep.map(r => Array.from({ length: g.cols }, (_, c) => g.get(r, c))))

reg('UNIQUE', 1, 1, (a) => {
  const g = asGrid(a[0]!)
  const seen = new Set<string>()
  const keep: number[] = []
  for (let r = 0; r < g.rows; r++) {
    const k = rowKey(g, r)
    if (!seen.has(k)) { seen.add(k); keep.push(r) }
  }
  return rowsOf(g, keep)
})
reg('FILTER', 2, 3, (a) => {
  const g = asGrid(a[0]!)
  const inc = asGrid(a[1]!)
  if (inc.rows !== g.rows || inc.cols !== 1) throw err('#VALUE!', '條件要是跟資料一樣長的單一欄')
  const keep: number[] = []
  for (let r = 0; r < g.rows; r++) if (bool(inc.get(r, 0))) keep.push(r)
  if (!keep.length) {
    if (a[2] !== undefined) return a[2]
    throw err('#N/A', '沒有符合條件的資料')
  }
  return rowsOf(g, keep)
})
reg('SORT', 1, 3, (a) => {
  const g = asGrid(a[0]!)
  const col = opt(a[1], int, 1) - 1
  if (col < 0 || col >= g.cols) throw err('#VALUE!', '排序欄號超出範圍')
  const dir = opt(a[2], v => (bool(v) ? 1 : -1), 1)
  const order = Array.from({ length: g.rows }, (_, r) => r)
  order.sort((x, y) => {
    const p = g.get(x, col)
    const q = g.get(y, col)
    if (isBlank(p) !== isBlank(q)) return isBlank(p) ? 1 : -1
    if (isError(p) || isError(q)) return 0
    return compare(p, q) * dir
  })
  return rowsOf(g, order)
})

/* ───────── 資訊 ───────── */
regElem('ISBLANK', 1, 1, x => x === null)
regElem('ISNUMBER', 1, 1, x => typeof x === 'number')
regElem('ISTEXT', 1, 1, x => typeof x === 'string')
regElem('ISNONTEXT', 1, 1, x => typeof x !== 'string')
regElem('ISLOGICAL', 1, 1, x => typeof x === 'boolean')
regElem('ISERROR', 1, 1, x => isError(x))
regElem('ISERR', 1, 1, x => isError(x) && x.value !== '#N/A')
regElem('ISNA', 1, 1, x => isError(x) && x.value === '#N/A')
regElem('ISEVEN', 1, 1, x => Math.trunc(num(x)) % 2 === 0)
regElem('ISODD', 1, 1, x => Math.abs(Math.trunc(num(x)) % 2) === 1)
reg('NA', 0, 0, () => err('#N/A'))

/* ───────── 日期 ───────── */
const todaySerial = () => { const d = new Date(); return dateSerial(d.getFullYear(), d.getMonth() + 1, d.getDate()) }
reg('TODAY', 0, 0, todaySerial)
reg('NOW', 0, 0, () => { const d = new Date(); return todaySerial() + (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400 })
regElem('DATE', 3, 3, (y, m, d) => {
  let year = int(y)
  if (year >= 0 && year < 1900) year += 1900
  const s = dateSerial(year, int(m), int(d))
  if (s < 0) throw err('#NUM!', '日期太早')
  return s
})
const date = (v: Scalar) => { const n = num(v); if (n < 0) throw err('#NUM!'); return serialParts(n) }
regElem('YEAR', 1, 1, x => date(x).y)
regElem('MONTH', 1, 1, x => date(x).m)
regElem('DAY', 1, 1, x => date(x).d)
regElem('HOUR', 1, 1, x => date(x).H)
regElem('MINUTE', 1, 1, x => date(x).M)
regElem('SECOND', 1, 1, x => date(x).S)
regElem('WEEKDAY', 1, 2, (x, t) => {
  const wd = date(x).wd
  const type = opt(t, int, 1)
  if (type === 1) return wd + 1
  if (type === 2) return ((wd + 6) % 7) + 1
  if (type === 3) return (wd + 6) % 7
  throw err('#NUM!', 'WEEKDAY 的類型只能是 1、2、3')
})
regElem('DATEVALUE', 1, 1, (x) => { const n = parseDate(str(x)); if (n === null) throw err('#VALUE!', '看不懂的日期，請寫成 2027-02-19'); return Math.floor(n) })
regElem('DAYS', 2, 2, (e, s) => Math.floor(num(e)) - Math.floor(num(s)))
regElem('DATEDIF', 3, 3, (s, e, u) => {
  const a = date(s)
  const b = date(e)
  const start = Math.floor(num(s))
  const end = Math.floor(num(e))
  if (end < start) throw err('#NUM!', '結束日比開始日早')
  const months = (b.y - a.y) * 12 + (b.m - a.m) - (b.d < a.d ? 1 : 0)
  switch (str(u).toUpperCase()) {
    case 'D': return end - start
    case 'M': return months
    case 'Y': return Math.floor(months / 12)
    default: throw err('#NUM!', '單位只能是 "D"、"M"、"Y"')
  }
})

export const FUNCTION_NAMES = [...FUNCTIONS.keys()].sort()
export { CellError, formatNumber }
