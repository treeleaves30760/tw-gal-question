import {
  displayAnswer, inputFields, isBlankItem, itemTitle, otherKey, validateSubmission,
  type Answers, type ErrorMap, type FormGroup, type FormSchema, type SubmissionPayload
} from '#shared/schema'

export interface Card { uid: string, answers: Answers }
export interface FormState { respondent: Answers, groups: Record<string, Card[]> }

let counter = 0
export const newUid = () => `c${Date.now().toString(36)}${(counter++).toString(36)}`

export function blankAnswers(fields: { key: string, type: string }[]): Answers {
  return Object.fromEntries(fields.filter(f => !['heading', 'note', 'image'].includes(f.type)).map(f => [f.key, f.type === 'checkbox' || f.type === 'file' ? [] : '']))
}

export function initialState(schema: FormSchema): FormState {
  return {
    respondent: blankAnswers(schema.respondent),
    groups: Object.fromEntries(schema.groups.map(g => [
      g.key,
      // 一開始的卡片編號要固定，伺服器與瀏覽器算出來的 id 才會一樣（不然 hydration 對不上）
      Array.from({ length: startCount(g) }, (_, i) => ({ uid: `${g.key}-i${i}`, answers: blankAnswers(g.fields) }))
    ]))
  }
}

/** max 為 1 的群組畫成單一區塊，一開始就有一張（選填的話空白就不送出） */
const startCount = (g: FormGroup) => (g.max === 1 ? 1 : Math.max(g.min, 0))

/** 新卡片沿用上一張的 carryOver 欄位（含「其他」的補充文字） */
export function nextCard(group: FormGroup, previous?: Card): Card {
  const answers = blankAnswers(group.fields)
  if (previous) {
    for (const key of group.carryOver ?? []) {
      const v = previous.answers[key]
      answers[key] = Array.isArray(v) ? [...v] : (v ?? '')
      const o = previous.answers[otherKey(key)]
      if (o !== undefined) answers[otherKey(key)] = o
    }
  }
  return { uid: newUid(), answers }
}

/** 草稿從 localStorage 讀回來時，只收跟目前 schema 對得上的部分 */
export function restoreState(schema: FormSchema, raw: unknown): FormState | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Partial<FormState>
  const base = initialState(schema)
  const pick = (answers: unknown, fields: { key: string, type: string }[]): Answers => {
    const src = (answers && typeof answers === 'object' ? answers : {}) as Answers
    const out = blankAnswers(fields)
    for (const f of fields) {
      const v = src[f.key]
      if (!(f.key in out)) continue
      if (f.type === 'checkbox' || f.type === 'file') out[f.key] = Array.isArray(v) ? v.filter(x => typeof x === 'string') : []
      else if (typeof v === 'string') out[f.key] = v
      const o = src[otherKey(f.key)]
      if (typeof o === 'string') out[otherKey(f.key)] = o
    }
    return out
  }
  base.respondent = pick(r.respondent, schema.respondent)
  for (const g of schema.groups) {
    const list = Array.isArray(r.groups?.[g.key]) ? r.groups![g.key]! : []
    if (list.length) {
      base.groups[g.key] = list.slice(0, g.max).map(c => ({
        uid: typeof c?.uid === 'string' ? c.uid : newUid(),
        answers: pick(c?.answers, g.fields)
      }))
    }
    if (base.groups[g.key]!.length < startCount(g)) {
      base.groups[g.key]!.push(...Array.from({ length: startCount(g) - base.groups[g.key]!.length }, () => nextCard(g)))
    }
  }
  return base
}

export function hasContent(schema: FormSchema, state: FormState): boolean {
  const respondentFilled = inputFields(schema.respondent).some((f) => {
    const v = state.respondent[f.key]
    return Array.isArray(v) ? v.length > 0 : String(v ?? '').trim() !== ''
  })
  return respondentFilled || schema.groups.some(g => (state.groups[g.key] ?? []).some(c => !isBlankItem(g, c.answers)))
}

/**
 * 組出送給伺服器的 payload，並把驗證錯誤的路徑從「第幾筆」換回「哪張卡片」。
 * 選填群組裡完全空白的卡片不送出也不算錯（伺服器端做一樣的事）。
 */
export function buildPayload(schema: FormSchema, state: FormState) {
  const payload: SubmissionPayload = { respondent: state.respondent, groups: {} }
  const indexToUid: Record<string, string[]> = {}
  for (const g of schema.groups) {
    const cards = (state.groups[g.key] ?? []).filter(c => g.min > 0 || !isBlankItem(g, c.answers))
    payload.groups[g.key] = cards.map(c => c.answers)
    indexToUid[g.key] = cards.map(c => c.uid)
  }
  const result = validateSubmission(schema, payload)
  const errors: ErrorMap = {}
  for (const [path, msg] of Object.entries(result.errors)) {
    const [scope, index, ...rest] = path.split('.')
    const uid = scope && index !== undefined && /^\d+$/.test(index) ? indexToUid[scope]?.[Number(index)] : undefined
    errors[uid ? [scope, uid, ...rest].join('.') : path] = msg
  }
  const counts = Object.fromEntries(schema.groups.map(g => [g.key, payload.groups[g.key]!.length]))
  return { payload, errors, ok: result.ok, counts }
}

/** 單張卡片是否已經填完整（左邊批改欄打勾用） */
export function cardComplete(group: FormGroup, card: Card): boolean {
  const r = validateSubmission(
    { version: 1, title: 'x', meta: [], chips: [], respondent: [], groups: [{ ...group, min: 1, max: 1 }] },
    { respondent: {}, groups: { [group.key]: [card.answers] } }
  )
  return r.ok
}

/** 送出失敗時的備援：整份內容轉成純文字，貼到群組裡也看得懂 */
export function toPlainText(schema: FormSchema, state: FormState): string {
  const lines: string[] = [`【${schema.title}】`]
  for (const f of inputFields(schema.respondent)) lines.push(`${f.label}：${displayAnswer(f, state.respondent) || '（未填）'}`)
  for (const g of schema.groups) {
    const cards = (state.groups[g.key] ?? []).filter(c => !isBlankItem(g, c.answers))
    if (!cards.length) continue
    lines.push('', `＝＝ ${g.title} ＝＝`)
    cards.forEach((c, i) => {
      lines.push('', `◆ ${itemTitle(g, i)}`)
      for (const f of inputFields(g.fields)) {
        const v = displayAnswer(f, c.answers)
        if (!v) continue
        lines.push(v.includes('\n') ? `${f.label}：\n${v}` : `${f.label}：${v}`)
      }
    })
  }
  return lines.join('\n')
}
