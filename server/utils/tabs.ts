import { createError } from 'h3'
import { cleanText } from '#shared/schema'

export interface TabRow { id: number, form_id: number, kind: 'responses' | 'free', group_key: string | null, name: string, meta_json: string }

export function requireTab(id: number): TabRow {
  const tab = useDb().prepare('SELECT * FROM tabs WHERE id = ?').get(id) as TabRow | undefined
  if (!tab) throw createError({ statusCode: 404, message: '找不到這個分頁' })
  return tab
}

const COL_ID = /^x[a-z0-9]{1,12}$/
const clampInt = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.trunc(Number(v))
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

/** 分頁的版面設定：欄寬、自訂欄、（自由分頁的）列數欄數。只收認得的鍵，其餘丟掉。 */
export function cleanTabMeta(kind: 'responses' | 'free', input: unknown): Record<string, unknown> {
  const m = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const widths: Record<string, number> = {}
  if (m.widths && typeof m.widths === 'object') {
    for (const [k, v] of Object.entries(m.widths as Record<string, unknown>).slice(0, 300)) {
      if (/^[A-Za-z0-9_]{1,40}$/.test(k)) widths[k] = clampInt(v, 40, 900, 120)
    }
  }
  const out: Record<string, unknown> = { widths }
  if (kind === 'responses') {
    const columns = Array.isArray(m.columns) ? m.columns.slice(0, 40) : []
    out.columns = columns
      .filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === 'object' && COL_ID.test(String((c as Record<string, unknown>).id)))
      .map(c => ({
        id: String(c.id),
        title: cleanText(c.title, false).slice(0, 40) || '自訂欄',
        fill: cleanText(c.fill, false).slice(0, 2000) || undefined
      }))
    if (Array.isArray(m.hidden)) out.hidden = m.hidden.filter(h => typeof h === 'string' && h.length < 50).slice(0, 100)
  } else {
    out.rows = clampInt(m.rows, 10, 2000, 50)
    out.cols = clampInt(m.cols, 3, 52, 12)
  }
  return out
}
