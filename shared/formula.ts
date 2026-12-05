/**
 * 公式字串的小工具。大家習慣照 Google 試算表的寫法直接打 =COUNTIF(題目!D:D, "採用")，
 * 中文輸入法也常打出全形的逗號、括號；這裡統一整理成標準寫法：
 * 非 ASCII 分頁名稱補上單引號、全形標點換成半形，這樣匯出到 Excel 也能直接算。
 */

type Piece = { text: string, kind: 'code' | 'string' | 'sheet' }

/** 把公式切成「程式碼／字串常值／已加引號的分頁名」三種片段，後續只改程式碼片段 */
function split(formula: string): Piece[] {
  const out: Piece[] = []
  let buf = ''
  let i = 0
  const flush = () => { if (buf) { out.push({ text: buf, kind: 'code' }); buf = '' } }
  while (i < formula.length) {
    const ch = formula[i]!
    if (ch === '"' || ch === "'") {
      flush()
      let j = i + 1
      while (j < formula.length) {
        if (formula[j] === ch) {
          if (formula[j + 1] === ch) { j += 2; continue }
          break
        }
        j++
      }
      out.push({ text: formula.slice(i, j + 1), kind: ch === '"' ? 'string' : 'sheet' })
      i = j + 1
      continue
    }
    buf += ch
    i++
  }
  flush()
  return out
}

export function quoteSheetName(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const FULLWIDTH: Record<string, string> = {
  '，': ',', '（': '(', '）': ')', '；': ';', '：': ':', '！': '!', '＜': '<', '＞': '>',
  '＝': '=', '＋': '+', '－': '-', '＊': '*', '／': '/', '＆': '&', '＾': '^', '％': '%', '＄': '$', '\u3000': ' '
}
const FULLWIDTH_RE = new RegExp(`[${Object.keys(FULLWIDTH).join('')}]`, 'g')

/** =COUNTIF(題目!D:D，"x") → =COUNTIF('題目'!D:D,"x") */
export function normalizeFormula(raw: string, sheetNames: string[]): string {
  if (!/^[=＝]/.test(raw)) return raw
  const names = [...sheetNames].filter(n => quoteSheetName(n) !== n).sort((a, b) => b.length - a.length)
  let out = `=${raw.slice(1)}`
  if (names.length) {
    const re = new RegExp(`(^|[^A-Za-z0-9_\\u0080-\\uFFFF])(${names.map(escapeRe).join('|')})[!！]`, 'g')
    out = split(out).map(p => p.kind === 'code' ? p.text.replace(re, (_m, pre: string, name: string) => `${pre}${quoteSheetName(name)}!`) : p.text).join('')
  }
  return split(out).map(p => p.kind === 'code' ? p.text.replace(FULLWIDTH_RE, ch => FULLWIDTH[ch]!) : p.text).join('')
}

const REF = /(^|[^A-Za-z0-9_.$])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![A-Za-z0-9_(])/g

/**
 * 整欄公式：以第 2 列（第一筆資料）為基準寫的公式，套到第 row 列時，把沒有 $ 的列號一起位移。
 * 例如 =LEN(H2) 套到第 5 列變成 =LEN(H5)，=H$1 不動。
 */
export function shiftFormulaRows(formula: string, fromRow: number, toRow: number): string {
  const delta = toRow - fromRow
  if (!delta || !formula.startsWith('=')) return formula
  return split(formula).map((p) => {
    if (p.kind !== 'code') return p.text
    return p.text.replace(REF, (_m, pre: string, cAbs: string, col: string, rAbs: string, row: string) => {
      const n = rAbs ? Number(row) : Math.max(1, Number(row) + delta)
      return `${pre}${cAbs}${col}${rAbs}${n}`
    })
  }).join('')
}

/** 0 → A、25 → Z、26 → AA */
export function columnLetter(index: number): string {
  let n = index + 1
  let s = ''
  while (n > 0) {
    const m = (n - 1) % 26
    s = String.fromCharCode(65 + m) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}
