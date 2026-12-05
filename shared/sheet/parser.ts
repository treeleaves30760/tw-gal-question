/**
 * 公式語法：Excel／Google 試算表的常用子集。
 * 支援 四則、^、%、&、比較、函數、儲存格與範圍（A1、$A$1、A1:B9、D:D、3:3）、
 * 分頁參照（題目!D:D、'總複習 劇情作'!A1）、陣列常值 {1,2;3,4}、錯誤常值 #N/A。
 */
import type { ErrorCode } from './values'

export type Node =
  | { t: 'num', v: number }
  | { t: 'str', v: string }
  | { t: 'bool', v: boolean }
  | { t: 'err', v: ErrorCode }
  | { t: 'empty' }
  | { t: 'name', name: string }
  | { t: 'ref', sheet?: string, row: number, col: number }
  /** r2／c2 為 -1 表示開放到分頁最後（整欄 D:D、整列 3:3） */
  | { t: 'range', sheet?: string, r1: number, c1: number, r2: number, c2: number }
  | { t: 'fn', name: string, args: Node[] }
  | { t: 'un', op: '-' | '+', a: Node }
  | { t: 'pct', a: Node }
  | { t: 'bin', op: string, a: Node, b: Node }
  | { t: 'arr', rows: Node[][] }

export class FormulaSyntaxError extends Error {}

type Tok =
  | { k: 'num', v: number }
  | { k: 'str', v: string }
  | { k: 'err', v: ErrorCode }
  | { k: 'sheet', v: string }
  | { k: 'id', v: string }
  | { k: 'op', v: string }
  | { k: 'eof' }

const isIdChar = (ch: string) => /[$A-Za-z0-9_.]/.test(ch) || (ch.charCodeAt(0) >= 0xC0 && !/[\s　，（）；：！＜＞＝＋－＊／＆＾％]/.test(ch))
const isIdStart = (ch: string) => isIdChar(ch) && !/[0-9.]/.test(ch)

function tokenize(src: string): Tok[] {
  const out: Tok[] = []
  let i = 0
  while (i < src.length) {
    const ch = src[i]!
    if (/\s/.test(ch)) { i++; continue }
    if (ch === '"' || ch === "'") {
      let j = i + 1
      let s = ''
      for (;;) {
        if (j >= src.length) throw new FormulaSyntaxError(ch === '"' ? '文字少了結尾的雙引號' : '分頁名稱少了結尾的單引號')
        if (src[j] === ch) {
          if (src[j + 1] === ch) { s += ch; j += 2; continue }
          break
        }
        s += src[j++]
      }
      i = j + 1
      if (ch === '"') out.push({ k: 'str', v: s })
      else {
        if (src[i] !== '!') throw new FormulaSyntaxError(`分頁名稱 '${s}' 後面要接驚嘆號，例如 '${s}'!A1`)
        out.push({ k: 'sheet', v: s })
        i++
      }
      continue
    }
    if (ch === '#') {
      const m = /^#(DIV\/0!|VALUE!|REF!|NAME\?|N\/A|NUM!|NULL!)/i.exec(src.slice(i))
      if (!m) throw new FormulaSyntaxError('看不懂的錯誤代碼')
      out.push({ k: 'err', v: m[0].toUpperCase() as ErrorCode })
      i += m[0].length
      continue
    }
    const num = /^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i))
    if (num && !(i > 0 && isIdChar(src[i - 1]!))) {
      out.push({ k: 'num', v: Number(num[0]) })
      i += num[0].length
      continue
    }
    if (isIdStart(ch)) {
      let j = i
      while (j < src.length && isIdChar(src[j]!)) j++
      const id = src.slice(i, j)
      i = j
      if (src[i] === '!') { out.push({ k: 'sheet', v: id }); i++ }
      else out.push({ k: 'id', v: id })
      continue
    }
    const two = src.slice(i, i + 2)
    if (two === '<=' || two === '>=' || two === '<>') { out.push({ k: 'op', v: two }); i += 2; continue }
    if ('+-*/^&=<>%(),;:{}'.includes(ch)) { out.push({ k: 'op', v: ch }); i++; continue }
    throw new FormulaSyntaxError(`看不懂「${ch}」`)
  }
  out.push({ k: 'eof' })
  return out
}

const CELL_RE = /^\$?([A-Za-z]{1,3})\$?(\d+)$/
const COL_RE = /^\$?([A-Za-z]{1,3})$/

export function columnIndex(letters: string): number {
  let n = 0
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

class Parser {
  private i = 0
  constructor(private toks: Tok[]) {}

  private peek(o = 0): Tok { return this.toks[Math.min(this.i + o, this.toks.length - 1)]! }
  private next(): Tok { return this.toks[this.i++] ?? { k: 'eof' } }
  private isOp(v: string, o = 0) { const t = this.peek(o); return t.k === 'op' && t.v === v }
  private expect(v: string) {
    if (!this.isOp(v)) throw new FormulaSyntaxError(v === ')' ? '括號沒有成對' : `這裡少了「${v}」`)
    this.i++
  }

  parse(): Node {
    const n = this.expr()
    const t = this.peek()
    if (t.k !== 'eof') throw new FormulaSyntaxError(t.k === 'op' && t.v === ')' ? '多了一個右括號' : '公式裡有多餘的內容，兩個值之間是不是少了運算符號或逗號？')
    return n
  }

  private expr(): Node { return this.comparison() }

  private binary(next: () => Node, ops: string[]): Node {
    let a = next()
    for (;;) {
      const t = this.peek()
      if (t.k !== 'op' || !ops.includes(t.v)) return a
      this.i++
      a = { t: 'bin', op: t.v, a, b: next() }
    }
  }
  private comparison = (): Node => this.binary(this.concat, ['=', '<>', '<', '>', '<=', '>='])
  private concat = (): Node => this.binary(this.additive, ['&'])
  private additive = (): Node => this.binary(this.mult, ['+', '-'])
  private mult = (): Node => this.binary(this.power, ['*', '/'])
  private power = (): Node => this.binary(this.unary, ['^'])

  private unary = (): Node => {
    if (this.isOp('-') || this.isOp('+')) {
      const op = (this.next() as { v: '-' | '+' }).v
      return { t: 'un', op, a: this.unary() }
    }
    let n = this.primary()
    while (this.isOp('%')) { this.i++; n = { t: 'pct', a: n } }
    return n
  }

  private primary(): Node {
    const t = this.peek()
    switch (t.k) {
      case 'num':
        if (this.isOp(':', 1) && Number.isInteger(t.v) && this.peek(2).k === 'num') return this.reference(undefined)
        this.i++
        return { t: 'num', v: t.v }
      case 'str': this.i++; return { t: 'str', v: t.v }
      case 'err': this.i++; return { t: 'err', v: t.v }
      case 'sheet': this.i++; return this.reference(t.v)
      case 'id': {
        if (this.isOp('(', 1)) return this.call()
        const u = t.v.toUpperCase()
        if ((u === 'TRUE' || u === 'FALSE') && !this.isOp(':', 1)) { this.i++; return { t: 'bool', v: u === 'TRUE' } }
        return this.reference(undefined)
      }
      case 'op':
        if (t.v === '(') { this.i++; const n = this.expr(); this.expect(')'); return n }
        if (t.v === '{') return this.array()
        throw new FormulaSyntaxError(t.v === ')' ? '括號裡是空的，或多了一個右括號' : `「${t.v}」前面少了值`)
      case 'eof':
        throw new FormulaSyntaxError('公式還沒寫完')
    }
  }

  private call(): Node {
    const name = (this.next() as { v: string }).v.toUpperCase()
    this.expect('(')
    const args: Node[] = []
    if (this.isOp(')')) { this.i++; return { t: 'fn', name, args } }
    for (;;) {
      if (this.isOp(',') || this.isOp(';') || this.isOp(')')) args.push({ t: 'empty' })
      else args.push(this.expr())
      if (this.isOp(',') || this.isOp(';')) { this.i++; continue }
      this.expect(')')
      return { t: 'fn', name, args }
    }
  }

  private array(): Node {
    this.expect('{')
    const rows: Node[][] = [[]]
    for (;;) {
      rows[rows.length - 1]!.push(this.expr())
      if (this.isOp(',')) { this.i++; continue }
      if (this.isOp(';')) { this.i++; rows.push([]); continue }
      this.expect('}')
      break
    }
    if (rows.some(r => r.length !== rows[0]!.length)) throw new FormulaSyntaxError('陣列每一列的長度要一樣')
    return { t: 'arr', rows }
  }

  /** 讀一個端點：儲存格、欄字母或列號 */
  private endpoint(): { kind: 'cell', row: number, col: number } | { kind: 'col', col: number } | { kind: 'row', row: number } | { kind: 'name', name: string } {
    const t = this.next()
    if (t.k === 'num') return { kind: 'row', row: t.v - 1 }
    if (t.k !== 'id') throw new FormulaSyntaxError('這裡應該是儲存格位置，例如 A1')
    const cell = CELL_RE.exec(t.v)
    if (cell) {
      const row = Number(cell[2]) - 1
      if (row < 0) throw new FormulaSyntaxError('列號從 1 開始')
      return { kind: 'cell', row, col: columnIndex(cell[1]!) }
    }
    const col = COL_RE.exec(t.v)
    if (col && this.isOp(':')) return { kind: 'col', col: columnIndex(col[1]!) }
    if (col && this.toks[this.i - 2]?.k === 'op' && (this.toks[this.i - 2] as { v: string }).v === ':') return { kind: 'col', col: columnIndex(col[1]!) }
    return { kind: 'name', name: t.v }
  }

  private reference(sheet: string | undefined): Node {
    const a = this.endpoint()
    if (a.kind === 'name') {
      if (sheet !== undefined) throw new FormulaSyntaxError(`分頁 ${sheet} 後面要接儲存格位置`)
      return { t: 'name', name: a.name }
    }
    if (!this.isOp(':')) {
      if (a.kind !== 'cell') throw new FormulaSyntaxError('整欄或整列要寫成 D:D 或 3:3')
      return { t: 'ref', sheet, row: a.row, col: a.col }
    }
    this.i++
    if (this.peek().k === 'sheet') this.i++ // A1:題目!B2，第二個分頁名略過
    const b = this.endpoint()
    if (a.kind === 'cell' && b.kind === 'cell') {
      return { t: 'range', sheet, r1: Math.min(a.row, b.row), c1: Math.min(a.col, b.col), r2: Math.max(a.row, b.row), c2: Math.max(a.col, b.col) }
    }
    if (a.kind === 'col' && b.kind === 'col') return { t: 'range', sheet, r1: 0, c1: Math.min(a.col, b.col), r2: -1, c2: Math.max(a.col, b.col) }
    if (a.kind === 'row' && b.kind === 'row') return { t: 'range', sheet, r1: Math.min(a.row, b.row), c1: 0, r2: Math.max(a.row, b.row), c2: -1 }
    throw new FormulaSyntaxError('範圍的兩端要同一種寫法，例如 A1:B9、D:D 或 3:5')
  }
}

/** 解析公式（不含開頭的 =） */
export function parseFormula(src: string): Node {
  return new Parser(tokenize(src)).parse()
}
