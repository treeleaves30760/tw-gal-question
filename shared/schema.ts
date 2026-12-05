/**
 * 表單 schema：一份「徵集活動」長什麼樣子。
 *
 * 前台依它畫出表單、後台依它長出試算表的欄位、伺服器依它驗證投稿，三方共用同一份定義，
 * 所以下次換主題只要在後台編輯 schema，不用改程式。
 *
 * 結構刻意只有兩層：
 * - respondent：每次投稿填一次的欄位（例如暱稱）
 * - groups：可重複的「卡片」群組（例如題目卡、單元提案）。每個 group 在後台是一張分頁，
 *   每張卡片是一列；respondent 欄位會攤平到該群組的每一列，方便篩選與排序。
 */

export const FIELD_TYPES = ['text', 'textarea', 'select', 'radio', 'checkbox'] as const
export type FieldType = typeof FIELD_TYPES[number]

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: '簡答（單行）',
  textarea: '詳答（多行）',
  select: '下拉選單',
  radio: '單選',
  checkbox: '多選'
}

export interface FieldOption {
  value: string
  label: string
  /** 選了這個選項時，必須另外填一段文字（例如「其他單元」要填單元名稱） */
  other?: boolean
}

export interface FormField {
  /** 穩定識別碼：答案以它為鍵儲存，建立後不應更動 */
  key: string
  label: string
  type: FieldType
  required?: boolean
  help?: string
  placeholder?: string
  options?: FieldOption[]
  /** 選了 other 選項時那段文字的欄位標題 */
  otherLabel?: string
  maxLength?: number
  /** 在桌面版佔半欄，讓短欄位兩兩並排 */
  half?: boolean
}

export interface FormGroup {
  key: string
  title: string
  description?: string
  /** 卡片標題，{n} 會換成序號，例如「第 {n} 題」 */
  itemLabel: string
  /** 「再加一張」按鈕文字 */
  addLabel: string
  min: number
  max: number
  /** 新增卡片時沿用上一張的這幾個欄位 */
  carryOver?: string[]
  /** 標示為選填區塊（版面上收在主要內容之後） */
  optional?: boolean
  fields: FormField[]
}

export interface MetaPair {
  label: string
  value: string
}

export interface FormSchema {
  version: 1
  /** 頁首小字，例如活動名稱 */
  kicker?: string
  title: string
  intro?: string
  meta: MetaPair[]
  /** 頁首的單元清單 */
  chips: string[]
  respondent: FormField[]
  groups: FormGroup[]
  /** 送出成功後的說明文字 */
  thanks?: string
}

export type AnswerValue = string | string[]
export type Answers = Record<string, AnswerValue>

export interface SubmissionPayload {
  respondent: Answers
  groups: Record<string, Answers[]>
}

/** select／radio 選到 other 選項時，補充文字存在這個鍵 */
export const otherKey = (key: string) => `${key}__other`

export const DEFAULT_TEXT_MAX = 200
export const DEFAULT_TEXTAREA_MAX = 4000
export const MAX_GROUP_ITEMS = 60

export function fieldMax(field: FormField): number {
  if (field.maxLength && field.maxLength > 0) return field.maxLength
  return field.type === 'textarea' ? DEFAULT_TEXTAREA_MAX : DEFAULT_TEXT_MAX
}

export function itemTitle(group: FormGroup, index: number): string {
  return group.itemLabel.replace('{n}', String(index + 1))
}

/** 把一個欄位的答案轉成人看得懂的字串（試算表、匯出、複製成文字共用） */
export function displayAnswer(field: FormField, answers: Answers): string {
  const raw = answers[field.key]
  if (field.type === 'checkbox') {
    const list = Array.isArray(raw) ? raw : []
    return list.map(value => field.options?.find(o => o.value === value)?.label ?? value).join('、')
  }
  const value = typeof raw === 'string' ? raw : ''
  if (field.type === 'select' || field.type === 'radio') {
    const option = field.options?.find(o => o.value === value)
    if (!option) return value
    if (option.other) {
      const extra = String(answers[otherKey(field.key)] ?? '').trim()
      return extra ? `${option.label}：${extra}` : option.label
    }
    return option.label
  }
  return value
}

/* ───────────── 文字衛生 ───────────── */

// 控制字元（保留 \t \n）、零寬與雙向覆寫字元。ZWJ（U+200D）不在名單內，以免誤殺 emoji 組合。
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​‌‎‏‪-‮⁠-⁤⁦-⁩﻿]/g

export function cleanText(value: unknown, multiline: boolean): string {
  if (typeof value !== 'string') return ''
  let text = value.normalize('NFC').replace(/\r\n?/g, '\n').replace(FORBIDDEN, '')
  if (!multiline) text = text.replace(/\s*\n\s*/g, ' ')
  return text.trim()
}

/* ───────────── 驗證（前後端共用） ───────────── */

export type ErrorMap = Record<string, string>

/** 錯誤路徑：respondent.<key>、<groupKey>.<index>.<key>、<groupKey>（群組層級） */
export function errorPath(scope: string, key: string, index?: number) {
  return index === undefined ? `${scope}.${key}` : `${scope}.${index}.${key}`
}

function validateField(field: FormField, answers: Answers, path: string, errors: ErrorMap, out: Answers) {
  const raw = answers[field.key]
  if (field.type === 'checkbox') {
    const allowed = new Set((field.options ?? []).map(o => o.value))
    const list = Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string' && allowed.has(v)) : []
    const unique = [...new Set(list)]
    if (field.required && !unique.length) errors[path] = '請至少選一項'
    out[field.key] = unique
    return
  }

  const multiline = field.type === 'textarea'
  const value = cleanText(raw, multiline)

  if (field.type === 'select' || field.type === 'radio') {
    if (!value) {
      if (field.required) errors[path] = '請選擇一項'
      out[field.key] = ''
      return
    }
    const option = field.options?.find(o => o.value === value)
    if (!option) {
      errors[path] = '選項不存在'
      out[field.key] = ''
      return
    }
    out[field.key] = value
    if (option.other) {
      const extra = cleanText(answers[otherKey(field.key)], false)
      if (!extra) errors[`${path}__other`] = `請填寫${field.otherLabel || '說明'}`
      else if ([...extra].length > DEFAULT_TEXT_MAX) errors[`${path}__other`] = `最多 ${DEFAULT_TEXT_MAX} 字`
      out[otherKey(field.key)] = extra
    }
    return
  }

  if (!value && field.required) errors[path] = '這一欄必填'
  const max = fieldMax(field)
  if ([...value].length > max) errors[path] = `最多 ${max} 字（目前 ${[...value].length} 字）`
  out[field.key] = value
}

export interface ValidationResult {
  ok: boolean
  errors: ErrorMap
  clean: SubmissionPayload
}

export function validateSubmission(schema: FormSchema, payload: unknown): ValidationResult {
  const errors: ErrorMap = {}
  const input = (payload && typeof payload === 'object' ? payload : {}) as Partial<SubmissionPayload>
  const respondentIn = (input.respondent && typeof input.respondent === 'object' ? input.respondent : {}) as Answers
  const groupsIn = (input.groups && typeof input.groups === 'object' ? input.groups : {}) as Record<string, unknown>

  const clean: SubmissionPayload = { respondent: {}, groups: {} }
  for (const field of schema.respondent) {
    validateField(field, respondentIn, errorPath('respondent', field.key), errors, clean.respondent)
  }

  for (const group of schema.groups) {
    const list = Array.isArray(groupsIn[group.key]) ? groupsIn[group.key] as unknown[] : []
    const max = Math.min(group.max, MAX_GROUP_ITEMS)
    if (list.length > max) errors[group.key] = `最多 ${max} 筆`
    if (list.length < group.min) errors[group.key] = `至少要 ${group.min} 筆`
    clean.groups[group.key] = list.slice(0, max).map((item, index) => {
      const answers = (item && typeof item === 'object' && !Array.isArray(item) ? item : {}) as Answers
      const out: Answers = {}
      for (const field of group.fields) {
        validateField(field, answers, errorPath(group.key, field.key, index), errors, out)
      }
      return out
    })
  }

  return { ok: Object.keys(errors).length === 0, errors, clean }
}

/** 一張卡片是否完全沒填（用來判斷選填群組裡的空卡） */
export function isBlankItem(group: FormGroup, answers: Answers): boolean {
  return group.fields.every((field) => {
    const v = answers[field.key]
    return Array.isArray(v) ? v.length === 0 : !String(v ?? '').trim()
  })
}

/* ───────────── schema 本身的驗證（後台編輯器存檔時） ───────────── */

const KEY_RE = /^[a-z][a-z0-9_]{0,31}$/

export function validateSchema(input: unknown): { ok: true, schema: FormSchema } | { ok: false, error: string } {
  const fail = (error: string) => ({ ok: false as const, error })
  if (!input || typeof input !== 'object') return fail('schema 格式錯誤')
  const s = input as Partial<FormSchema>
  const title = cleanText(s.title, false)
  if (!title) return fail('表單需要標題')
  if (!Array.isArray(s.groups) || !Array.isArray(s.respondent)) return fail('缺少欄位定義')

  const cleanFields = (fields: unknown, where: string): FormField[] | string => {
    if (!Array.isArray(fields)) return `${where}缺少欄位`
    const seen = new Set<string>()
    const out: FormField[] = []
    for (const raw of fields) {
      const f = raw as Partial<FormField>
      if (!f || typeof f.key !== 'string' || !KEY_RE.test(f.key)) return `${where}有欄位代號不合法`
      if (seen.has(f.key)) return `${where}有重複的欄位代號 ${f.key}`
      seen.add(f.key)
      if (!FIELD_TYPES.includes(f.type as FieldType)) return `${where}有未知的題型`
      const label = cleanText(f.label, false)
      if (!label) return `${where}有欄位沒有標題`
      const field: FormField = { key: f.key, label, type: f.type as FieldType }
      if (f.required) field.required = true
      if (f.half) field.half = true
      const help = cleanText(f.help, true)
      if (help) field.help = help.slice(0, 600)
      const placeholder = cleanText(f.placeholder, false)
      if (placeholder) field.placeholder = placeholder.slice(0, 200)
      if (typeof f.maxLength === 'number' && f.maxLength > 0) field.maxLength = Math.min(Math.trunc(f.maxLength), 20000)
      if (field.type === 'select' || field.type === 'radio' || field.type === 'checkbox') {
        const options: FieldOption[] = []
        const values = new Set<string>()
        for (const o of Array.isArray(f.options) ? f.options : []) {
          const label = cleanText(o?.label, false)
          const value = cleanText(o?.value, false) || label
          if (!label || values.has(value)) continue
          values.add(value)
          options.push(o?.other && field.type !== 'checkbox' ? { value, label, other: true } : { value, label })
        }
        if (!options.length) return `「${label}」至少要有一個選項`
        field.options = options
        const otherLabel = cleanText(f.otherLabel, false)
        if (otherLabel) field.otherLabel = otherLabel
      }
      out.push(field)
    }
    return out
  }

  const respondent = cleanFields(s.respondent, '投稿人區塊')
  if (typeof respondent === 'string') return fail(respondent)

  const groups: FormGroup[] = []
  const groupKeys = new Set<string>()
  for (const raw of s.groups) {
    const g = raw as Partial<FormGroup>
    if (!g || typeof g.key !== 'string' || !KEY_RE.test(g.key) || groupKeys.has(g.key)) return fail('區塊代號不合法或重複')
    groupKeys.add(g.key)
    const gTitle = cleanText(g.title, false)
    if (!gTitle) return fail('每個區塊都需要標題')
    const fields = cleanFields(g.fields, `「${gTitle}」`)
    if (typeof fields === 'string') return fail(fields)
    if (!fields.length) return fail(`「${gTitle}」至少要有一個欄位`)
    const min = Math.max(0, Math.min(MAX_GROUP_ITEMS, Math.trunc(Number(g.min) || 0)))
    const max = Math.max(Math.max(1, min), Math.min(MAX_GROUP_ITEMS, Math.trunc(Number(g.max) || MAX_GROUP_ITEMS)))
    const keys = new Set(fields.map(f => f.key))
    groups.push({
      key: g.key,
      title: gTitle,
      description: cleanText(g.description, true) || undefined,
      itemLabel: cleanText(g.itemLabel, false) || '第 {n} 筆',
      addLabel: cleanText(g.addLabel, false) || '再加一筆',
      min,
      max,
      carryOver: (Array.isArray(g.carryOver) ? g.carryOver : []).filter(k => keys.has(k)),
      optional: Boolean(g.optional) || undefined,
      fields
    })
  }
  if (!groups.length) return fail('至少要有一個區塊')

  return {
    ok: true,
    schema: {
      version: 1,
      kicker: cleanText(s.kicker, false) || undefined,
      title,
      intro: cleanText(s.intro, true) || undefined,
      meta: (Array.isArray(s.meta) ? s.meta : [])
        .map(m => ({ label: cleanText(m?.label, false), value: cleanText(m?.value, false) }))
        .filter(m => m.label && m.value)
        .slice(0, 8),
      chips: (Array.isArray(s.chips) ? s.chips : []).map(c => cleanText(c, false)).filter(Boolean).slice(0, 16),
      respondent,
      groups,
      thanks: cleanText(s.thanks, true) || undefined
    }
  }
}

/** 產生新的欄位代號（後台編輯器新增欄位時用） */
export function newKey(prefix = 'f'): string {
  const rand = Math.random().toString(36).slice(2, 8)
  return `${prefix}_${rand}`
}
