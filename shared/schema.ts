/**
 * 表單 schema：一份表單長什麼樣子。
 *
 * 前台依它畫出表單、後台依它長出試算表的欄位、伺服器依它驗證投稿、API 讓 AI 依它建表單，
 * 四方共用同一份定義。
 *
 * 結構只有兩層：
 * - respondent：每次投稿填一次的欄位（例如暱稱）
 * - groups：可重複的「卡片」群組（例如題目卡）。每個 group 在後台是一張分頁，每張卡片是一列；
 *   respondent 欄位會攤平到該群組的每一列，方便篩選與排序。
 *
 * 欄位分成「作答欄位」與「版面區塊」（標題、說明、圖片）。任何欄位與群組都能設 showIf，
 * 依前面的答案決定要不要出現；沒出現的欄位不檢查必填，也不會存下答案。
 */
import { validateTheme, ASSET_ID_RE, type Issue, type ThemeSpec } from './theme'

export const INPUT_TYPES = ['text', 'textarea', 'select', 'radio', 'checkbox', 'number', 'date', 'scale', 'rating', 'email', 'url', 'file'] as const
export const BLOCK_TYPES = ['heading', 'note', 'image'] as const
export const FIELD_TYPES = [...INPUT_TYPES, ...BLOCK_TYPES] as const
export type InputType = typeof INPUT_TYPES[number]
export type BlockType = typeof BLOCK_TYPES[number]
export type FieldType = typeof FIELD_TYPES[number]

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: '簡答（單行）',
  textarea: '詳答（多行）',
  select: '下拉選單',
  radio: '單選',
  checkbox: '多選',
  number: '數字',
  date: '日期',
  scale: '線性刻度',
  rating: '星等評分',
  email: 'Email',
  url: '網址',
  file: '上傳檔案',
  heading: '區段標題',
  note: '說明文字',
  image: '圖片'
}

export const isBlock = (f: { type: string }) => (BLOCK_TYPES as readonly string[]).includes(f.type)
export const hasOptions = (f: { type: string }) => f.type === 'select' || f.type === 'radio' || f.type === 'checkbox'
export const isNumeric = (f: { type: string }) => f.type === 'number' || f.type === 'scale' || f.type === 'rating'

export interface FieldOption {
  value: string
  label: string
  /** 選了這個選項時，必須另外填一段文字（例如「其他單元」要填單元名稱） */
  other?: boolean
}

export const CONDITION_OPS = ['eq', 'neq', 'in', 'notIn', 'includes', 'excludes', 'filled', 'empty', 'gt', 'gte', 'lt', 'lte'] as const
export type ConditionOp = typeof CONDITION_OPS[number]
export type Condition =
  | { field: string, op: ConditionOp, value?: string | number | string[] }
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }

export const CONDITION_OP_LABELS: Record<ConditionOp, string> = {
  eq: '是', neq: '不是', in: '是其中之一', notIn: '不是其中任何一個',
  includes: '有勾選', excludes: '沒有勾選', filled: '有填', empty: '沒填',
  gt: '大於', gte: '大於等於', lt: '小於', lte: '小於等於'
}

export type FileAccept = 'image' | 'document' | 'any'
export const FILE_ACCEPT_LABELS: Record<FileAccept, string> = {
  image: '圖片（PNG、JPEG、WebP、GIF）',
  document: 'PDF',
  any: '圖片或 PDF'
}
export const MAX_FILE_MB = 10
export const MAX_FILES = 10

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
  /** number：範圍與間隔；scale：刻度兩端（預設 1–5）；rating：最高星數（max，預設 5） */
  min?: number
  max?: number
  step?: number
  /** number 的單位，例如「題」、「人」 */
  unit?: string
  /** scale 兩端的文字，例如「完全不同意」、「非常同意」 */
  minLabel?: string
  maxLabel?: string
  /** file：可以上傳的種類、最多幾個、每個多大 */
  accept?: FileAccept
  maxFiles?: number
  maxSizeMB?: number
  /** image 區塊：素材編號與替代文字 */
  image?: string
  alt?: string
  /** 依前面的答案決定要不要出現 */
  showIf?: Condition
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
  /** 依投稿人欄位的答案決定整個區塊要不要出現（只能參照 respondent.*） */
  showIf?: Condition
  fields: FormField[]
}

export interface MetaPair {
  label: string
  value: string
}

/** 介面文字；{n} 會換成數量 */
export interface FormLabels {
  /** 送出按鈕，例如「送出 {n} 題」 */
  submit?: string
  /** 成功標題，例如「收到 {n} 筆，謝謝出題！」 */
  done?: string
  /** 成功後再填一次的按鈕 */
  again?: string
  /** 卡片刪除按鈕 */
  remove?: string
  /** 黃卷卷頭右上角的計數格，例如「已出」 */
  counter?: string
  /** 投稿人區塊的標題（非黃卷主題） */
  respondent?: string
}

export interface FormSchema {
  version: 1 | 2
  /** 頁首小字，例如活動名稱 */
  kicker?: string
  title: string
  intro?: string
  meta: MetaPair[]
  /** 頁首的標籤清單（例如出題範圍） */
  chips: string[]
  respondent: FormField[]
  groups: FormGroup[]
  /** 送出成功後的說明文字 */
  thanks?: string
  labels?: FormLabels
  /** 沒寫就沿用活動的主題 */
  theme?: ThemeSpec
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
export const scaleRange = (f: FormField): [number, number] => [f.min ?? 1, f.max ?? 5]
export const ratingMax = (f: FormField) => f.max ?? 5
export const fileLimit = (f: FormField) => ({ count: f.maxFiles ?? 1, mb: f.maxSizeMB ?? 5, accept: f.accept ?? 'image' })

export function itemTitle(group: FormGroup, index: number): string {
  return group.itemLabel.replace('{n}', String(index + 1))
}
export const fill = (template: string, n: number) => template.replace('{n}', String(n))

/** 投稿人欄位只放作答欄位（版面區塊沒有答案） */
export const inputFields = (fields: FormField[]) => fields.filter(f => !isBlock(f))

/** 把一個欄位的答案轉成人看得懂的字串（試算表、匯出、複製成文字共用） */
export function displayAnswer(field: FormField, answers: Answers): string {
  const raw = answers[field.key]
  if (field.type === 'checkbox') {
    const list = Array.isArray(raw) ? raw : []
    return list.map(value => field.options?.find(o => o.value === value)?.label ?? value).join('、')
  }
  if (field.type === 'file') {
    const list = Array.isArray(raw) ? raw : []
    return list.length ? `${list.length} 個檔案` : ''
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

/* ───────────── 條件 ───────────── */

const filled = (v: AnswerValue | undefined) => (Array.isArray(v) ? v.length > 0 : String(v ?? '').trim() !== '')

/** 判斷條件。lookup 依欄位參照（key 或 respondent.key）回傳目前的答案；看不到的欄位回傳 undefined */
export function evaluateCondition(cond: Condition, lookup: (ref: string) => AnswerValue | undefined): boolean {
  if ('all' in cond) return cond.all.every(c => evaluateCondition(c, lookup))
  if ('any' in cond) return cond.any.some(c => evaluateCondition(c, lookup))
  if ('not' in cond) return !evaluateCondition(cond.not, lookup)
  const v = lookup(cond.field)
  const list = Array.isArray(v) ? v : v === undefined || v === '' ? [] : [v]
  const target = cond.value
  const targets = Array.isArray(target) ? target.map(String) : target === undefined ? [] : [String(target)]
  const num = (x: unknown) => (x === undefined || x === '' ? Number.NaN : Number(x))
  switch (cond.op) {
    case 'filled': return filled(v)
    case 'empty': return !filled(v)
    case 'eq': return Array.isArray(v) ? list.includes(String(target)) : String(v ?? '') === String(target ?? '')
    case 'neq': return Array.isArray(v) ? !list.includes(String(target)) : String(v ?? '') !== String(target ?? '')
    case 'in': return list.some(x => targets.includes(x))
    case 'notIn': return !list.some(x => targets.includes(x))
    case 'includes': return targets.every(t => list.includes(t))
    case 'excludes': return !targets.some(t => list.includes(t))
    case 'gt': return num(v) > num(target)
    case 'gte': return num(v) >= num(target)
    case 'lt': return num(v) < num(target)
    case 'lte': return num(v) <= num(target)
  }
}

/**
 * 依序算出哪些欄位看得到。被隱藏的欄位在後面的條件裡當作沒填，所以「連鎖隱藏」會自然成立。
 * outer：投稿人區塊的答案與可見欄位（群組內的條件可以參照 respondent.*）
 */
export function visibleFields(
  fields: FormField[],
  answers: Answers,
  outer?: { answers: Answers, visible: Set<string> }
): Set<string> {
  const visible = new Set<string>()
  const lookup = (ref: string): AnswerValue | undefined => {
    if (ref.startsWith('respondent.')) {
      const k = ref.slice(11)
      return outer && outer.visible.has(k) ? outer.answers[k] : undefined
    }
    return visible.has(ref) ? answers[ref] : undefined
  }
  for (const f of fields) {
    if (!f.showIf || evaluateCondition(f.showIf, lookup)) visible.add(f.key)
  }
  return visible
}

export function groupVisible(group: FormGroup, respondent: Answers, respondentVisible: Set<string>): boolean {
  if (!group.showIf) return true
  return evaluateCondition(group.showIf, (ref) => {
    const k = ref.startsWith('respondent.') ? ref.slice(11) : ref
    return respondentVisible.has(k) ? respondent[k] : undefined
  })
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

/* ───────────── 投稿驗證（前後端共用） ───────────── */

export type ErrorMap = Record<string, string>

/** 錯誤路徑：respondent.<key>、<groupKey>.<index>.<key>、<groupKey>（群組層級） */
export function errorPath(scope: string, key: string, index?: number) {
  return index === undefined ? `${scope}.${key}` : `${scope}.${index}.${key}`
}

export const UPLOAD_ID_RE = /^[A-Za-z0-9_-]{16,32}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

function validDate(s: string) {
  const m = DATE_RE.exec(s)
  if (!m) return false
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3])
}
/** 數字統一存成字串，去掉多餘的 0，例如 "007.50" → "7.5" */
export function normalizeNumber(s: string): string | null {
  const t = s.normalize('NFKC').trim().replace(/[，,]/g, '').replace(/^＋/, '+').replace(/^－/, '-')
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(t)) return null
  return String(Number(t))
}

export interface ValidateOptions {
  /** 伺服器端：確認上傳檔案確實存在且屬於這份表單；回傳錯誤訊息或 null */
  checkUpload?: (id: string, field: FormField) => string | null
}

function validateField(field: FormField, answers: Answers, path: string, errors: ErrorMap, out: Answers, opts: ValidateOptions) {
  const raw = answers[field.key]
  if (field.type === 'checkbox' || field.type === 'file') {
    const list = Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : []
    let unique = [...new Set(list)]
    if (field.type === 'checkbox') {
      const allowed = new Set((field.options ?? []).map(o => o.value))
      unique = unique.filter(v => allowed.has(v))
      if (field.required && !unique.length) errors[path] = '請至少選一項'
    } else {
      const { count } = fileLimit(field)
      if (field.required && !unique.length) errors[path] = '請上傳檔案'
      else if (unique.length > count) errors[path] = `最多 ${count} 個檔案`
      else if (unique.some(id => !UPLOAD_ID_RE.test(id))) errors[path] = '檔案編號不正確，請重新上傳'
      else if (opts.checkUpload) {
        for (const id of unique) {
          const problem = opts.checkUpload(id, field)
          if (problem) { errors[path] = problem; break }
        }
      }
    }
    out[field.key] = unique
    return
  }

  const multiline = field.type === 'textarea'
  const value = cleanText(raw, multiline)
  out[field.key] = value

  if (field.type === 'select' || field.type === 'radio') {
    if (!value) {
      if (field.required) errors[path] = '請選擇一項'
      return
    }
    const option = field.options?.find(o => o.value === value)
    if (!option) {
      errors[path] = '選項不存在'
      out[field.key] = ''
      return
    }
    if (option.other) {
      const extra = cleanText(answers[otherKey(field.key)], false)
      if (!extra) errors[`${path}__other`] = `請填寫${field.otherLabel || '說明'}`
      else if ([...extra].length > DEFAULT_TEXT_MAX) errors[`${path}__other`] = `最多 ${DEFAULT_TEXT_MAX} 字`
      out[otherKey(field.key)] = extra
    }
    return
  }

  if (!value) {
    if (field.required) errors[path] = field.type === 'scale' || field.type === 'rating' ? '請選一個分數' : '這一欄必填'
    return
  }

  switch (field.type) {
    case 'number': {
      const n = normalizeNumber(value)
      if (n === null) { errors[path] = '請填數字'; return }
      const x = Number(n)
      if (field.min !== undefined && x < field.min) errors[path] = `不能小於 ${field.min}`
      else if (field.max !== undefined && x > field.max) errors[path] = `不能大於 ${field.max}`
      else if (field.step && field.step > 0) {
        const base = field.min ?? 0
        const k = (x - base) / field.step
        if (Math.abs(k - Math.round(k)) > 1e-9) errors[path] = `要是 ${field.step} 的倍數`
      }
      out[field.key] = n
      return
    }
    case 'scale': case 'rating': {
      const [lo, hi] = field.type === 'scale' ? scaleRange(field) : [1, ratingMax(field)]
      const x = Number(value)
      if (!Number.isInteger(x) || x < lo || x > hi) errors[path] = `請選 ${lo} 到 ${hi}`
      out[field.key] = String(x)
      return
    }
    case 'date':
      if (!validDate(value)) errors[path] = '日期格式要是 YYYY-MM-DD'
      else if (field.min !== undefined || field.max !== undefined) { /* 日期範圍用不到，保留 */ }
      return
    case 'email':
      if (!EMAIL_RE.test(value) || value.length > 254) errors[path] = 'Email 格式不正確'
      return
    case 'url':
      try {
        const u = new URL(value)
        if (u.protocol !== 'https:' && u.protocol !== 'http:') errors[path] = '網址要以 http:// 或 https:// 開頭'
      } catch { errors[path] = '網址格式不正確，記得加上 https://' }
      if (value.length > 2000) errors[path] = '網址太長'
      return
    default: {
      const max = fieldMax(field)
      if ([...value].length > max) errors[path] = `最多 ${max} 字（目前 ${[...value].length} 字）`
    }
  }
}

/** 單一欄位的檢查與正規化（後台改單筆內容時用）；不檢查必填 */
export function cleanFieldValue(field: FormField, answers: Answers, opts: ValidateOptions = {}): { value: Answers, error: string | null } {
  const errors: ErrorMap = {}
  const out: Answers = {}
  validateField({ ...field, required: false }, answers, 'x', errors, out, opts)
  return { value: out, error: errors.x ?? errors.x__other ?? null }
}

export interface ValidationResult {
  ok: boolean
  errors: ErrorMap
  clean: SubmissionPayload
}

export function validateSubmission(schema: FormSchema, payload: unknown, opts: ValidateOptions = {}): ValidationResult {
  const errors: ErrorMap = {}
  const input = (payload && typeof payload === 'object' ? payload : {}) as Partial<SubmissionPayload>
  const respondentIn = (input.respondent && typeof input.respondent === 'object' ? input.respondent : {}) as Answers
  const groupsIn = (input.groups && typeof input.groups === 'object' ? input.groups : {}) as Record<string, unknown>

  const clean: SubmissionPayload = { respondent: {}, groups: {} }
  const rVisible = visibleFields(schema.respondent, respondentIn)
  for (const field of schema.respondent) {
    if (isBlock(field) || !rVisible.has(field.key)) continue
    validateField(field, respondentIn, errorPath('respondent', field.key), errors, clean.respondent, opts)
  }
  const outer = { answers: clean.respondent, visible: rVisible }

  for (const group of schema.groups) {
    if (!groupVisible(group, clean.respondent, rVisible)) { clean.groups[group.key] = []; continue }
    const list = Array.isArray(groupsIn[group.key]) ? groupsIn[group.key] as unknown[] : []
    const max = Math.min(group.max, MAX_GROUP_ITEMS)
    if (list.length > max) errors[group.key] = `最多 ${max} 筆`
    if (list.length < group.min) errors[group.key] = `至少要 ${group.min} 筆`
    clean.groups[group.key] = list.slice(0, max).map((item, index) => {
      const answers = (item && typeof item === 'object' && !Array.isArray(item) ? item : {}) as Answers
      const visible = visibleFields(group.fields, answers, outer)
      const out: Answers = {}
      for (const field of group.fields) {
        if (isBlock(field) || !visible.has(field.key)) continue
        validateField(field, answers, errorPath(group.key, field.key, index), errors, out, opts)
      }
      return out
    })
  }

  return { ok: Object.keys(errors).length === 0, errors, clean }
}

/** 一張卡片是否完全沒填（用來判斷選填群組裡的空卡） */
export function isBlankItem(group: FormGroup, answers: Answers): boolean {
  return group.fields.every(field => isBlock(field) || !filled(answers[field.key]))
}

/* ───────────── schema 本身的驗證（後台編輯器存檔、API 建表單時） ───────────── */

export const KEY_RE = /^[a-z][a-z0-9_]{0,31}$/

export interface SchemaCheck {
  ok: boolean
  schema?: FormSchema
  errors: Issue[]
  warnings: Issue[]
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined)

/**
 * 檢查並整理 schema。所有問題一次列完（附上路徑，例如 groups[0].fields[2].options），
 * 方便人或 AI 一次改好。errors 會擋下存檔；warnings 只是提醒。
 */
export function checkSchema(input: unknown): SchemaCheck {
  const errors: Issue[] = []
  const warnings: Issue[] = []
  const err = (path: string, message: string) => errors.push({ path, message })
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: [{ path: '', message: 'schema 要是一個物件' }], warnings }
  const s = input as Partial<FormSchema> & Record<string, unknown>
  const title = cleanText(s.title, false)
  if (!title) err('title', '表單需要標題')
  if (!Array.isArray(s.respondent)) err('respondent', 'respondent 要是陣列（沒有投稿人欄位就給 []）')
  if (!Array.isArray(s.groups)) err('groups', 'groups 要是陣列')

  /** 條件只能參照「前面」的欄位，避免互相依賴 */
  const checkCondition = (cond: unknown, path: string, available: Map<string, FormField>, depth = 0): Condition | undefined => {
    if (!cond || typeof cond !== 'object' || Array.isArray(cond)) { err(path, '條件要是物件'); return undefined }
    if (depth > 4) { err(path, '條件巢狀太深'); return undefined }
    const c = cond as Record<string, unknown>
    if (Array.isArray(c.all) || Array.isArray(c.any)) {
      const k = Array.isArray(c.all) ? 'all' : 'any'
      const list = (c[k] as unknown[]).map((x, i) => checkCondition(x, `${path}.${k}[${i}]`, available, depth + 1)).filter(Boolean) as Condition[]
      if (!list.length) { err(path, `${k} 裡至少要有一個條件`); return undefined }
      return k === 'all' ? { all: list } : { any: list }
    }
    if (c.not) {
      const inner = checkCondition(c.not, `${path}.not`, available, depth + 1)
      return inner ? { not: inner } : undefined
    }
    const ref = typeof c.field === 'string' ? c.field : ''
    const target = available.get(ref)
    if (!target) { err(`${path}.field`, ref ? `條件參照的「${ref}」不存在，或排在這個欄位後面（只能參照前面的欄位）` : '條件要寫 field'); return undefined }
    if (isBlock(target)) { err(`${path}.field`, `「${ref}」是版面區塊，沒有答案可以判斷`); return undefined }
    const op = c.op as ConditionOp
    if (!CONDITION_OPS.includes(op)) { err(`${path}.op`, `op 只能是 ${CONDITION_OPS.join('、')}`); return undefined }
    const out: Condition = { field: ref, op }
    if (op !== 'filled' && op !== 'empty') {
      const v = c.value
      if (Array.isArray(v)) out.value = v.map(String)
      else if (typeof v === 'string' || typeof v === 'number') out.value = v
      else { err(`${path}.value`, '這個條件需要 value'); return undefined }
      if (hasOptions(target)) {
        const values = new Set((target.options ?? []).map(o => o.value))
        const listV = Array.isArray(out.value) ? out.value : [String(out.value)]
        const unknown = listV.filter(x => !values.has(x))
        if (unknown.length) err(`${path}.value`, `「${target.label}」沒有選項代號 ${unknown.join('、')}（要寫選項的 value，不是 label）`)
      }
      if (['gt', 'gte', 'lt', 'lte'].includes(op) && !Number.isFinite(Number(out.value))) err(`${path}.value`, '大小比較的 value 要是數字')
    }
    return out
  }

  const cleanFields = (fields: unknown, where: string, outer?: Map<string, FormField>): FormField[] => {
    if (!Array.isArray(fields)) return []
    const seen = new Map<string, FormField>()
    const out: FormField[] = []
    fields.forEach((raw, i) => {
      const path = `${where}[${i}]`
      const f = (raw && typeof raw === 'object' ? raw : {}) as Partial<FormField> & Record<string, unknown>
      if (typeof f.key !== 'string' || !KEY_RE.test(f.key)) { err(`${path}.key`, `欄位代號「${String(f.key ?? '')}」不合法：要小寫英文開頭，只能有小寫英文、數字、底線，最多 32 字`); return }
      if (seen.has(f.key)) { err(`${path}.key`, `欄位代號 ${f.key} 重複了`); return }
      if (!FIELD_TYPES.includes(f.type as FieldType)) { err(`${path}.type`, `未知的題型「${String(f.type)}」；可用：${FIELD_TYPES.join('、')}`); return }
      const type = f.type as FieldType
      const label = cleanText(f.label, false)
      if (!label && type !== 'note' && type !== 'image') err(`${path}.label`, '欄位需要標題')
      const field: FormField = { key: f.key, label, type }
      if (f.required && !isBlock(field)) field.required = true
      if (f.half) field.half = true
      const help = cleanText(f.help, true)
      if (help) field.help = help.slice(0, type === 'note' ? 4000 : 600)
      if (type === 'note' && !help) err(`${path}.help`, '說明文字區塊要在 help 寫內容')
      const placeholder = cleanText(f.placeholder, false)
      if (placeholder) field.placeholder = placeholder.slice(0, 200)
      if (type === 'text' || type === 'textarea') {
        const m = num(f.maxLength)
        if (m !== undefined && m > 0) field.maxLength = Math.min(Math.trunc(m), 20000)
      }
      if (hasOptions(field)) {
        const options: FieldOption[] = []
        const values = new Set<string>()
        for (const o of Array.isArray(f.options) ? f.options : []) {
          const ol = cleanText(o?.label, false)
          const ov = cleanText(o?.value, false) || ol
          if (!ol) continue
          if (values.has(ov)) { err(`${path}.options`, `選項代號 ${ov} 重複了`); continue }
          values.add(ov)
          options.push(o?.other && type !== 'checkbox' ? { value: ov, label: ol, other: true } : { value: ov, label: ol })
        }
        if (!options.length) err(`${path}.options`, `「${label}」至少要有一個選項`)
        if (options.length > 200) err(`${path}.options`, '選項最多 200 個')
        field.options = options
        const otherLabel = cleanText(f.otherLabel, false)
        if (otherLabel) field.otherLabel = otherLabel
      }
      if (type === 'number') {
        const mn = num(f.min)
        const mx = num(f.max)
        const st = num(f.step)
        if (mn !== undefined) field.min = mn
        if (mx !== undefined) field.max = mx
        if (st !== undefined && st > 0) field.step = st
        if (mn !== undefined && mx !== undefined && mn > mx) err(`${path}.min`, 'min 不能大於 max')
        const unit = cleanText(f.unit, false)
        if (unit) field.unit = unit.slice(0, 12)
      }
      if (type === 'scale') {
        const mn = Math.trunc(num(f.min) ?? 1)
        const mx = Math.trunc(num(f.max) ?? 5)
        if (mn < 0 || mn > 1) err(`${path}.min`, '刻度從 0 或 1 開始')
        if (mx < 2 || mx > 10 || mx <= mn) err(`${path}.max`, '刻度最大值要在 2–10 之間')
        field.min = mn
        field.max = mx
        const lo = cleanText(f.minLabel, false)
        const hi = cleanText(f.maxLabel, false)
        if (lo) field.minLabel = lo.slice(0, 40)
        if (hi) field.maxLabel = hi.slice(0, 40)
      }
      if (type === 'rating') {
        const mx = Math.trunc(num(f.max) ?? 5)
        if (mx < 3 || mx > 10) err(`${path}.max`, '星等最多 3–10 顆')
        field.max = mx
      }
      if (type === 'file') {
        const accept = (f.accept ?? 'image') as FileAccept
        if (!['image', 'document', 'any'].includes(accept)) err(`${path}.accept`, 'accept 只能是 image、document、any')
        field.accept = accept
        const count = Math.trunc(num(f.maxFiles) ?? 1)
        const mb = num(f.maxSizeMB) ?? 5
        if (count < 1 || count > MAX_FILES) err(`${path}.maxFiles`, `maxFiles 要在 1–${MAX_FILES} 之間`)
        if (mb <= 0 || mb > MAX_FILE_MB) err(`${path}.maxSizeMB`, `maxSizeMB 要在 0–${MAX_FILE_MB} 之間`)
        field.maxFiles = count
        field.maxSizeMB = mb
      }
      if (type === 'image') {
        if (typeof f.image !== 'string' || !ASSET_ID_RE.test(f.image)) err(`${path}.image`, '圖片區塊要填上傳素材後拿到的 id')
        else field.image = f.image
        const alt = cleanText(f.alt, false)
        if (alt) field.alt = alt.slice(0, 200)
        else warnings.push({ path: `${path}.alt`, message: '圖片最好寫替代文字（alt），讓看不到圖的人也知道內容' })
      }
      if (f.showIf !== undefined && f.showIf !== null) {
        const available = new Map<string, FormField>(seen)
        if (outer) for (const [k, v] of outer) available.set(`respondent.${k}`, v)
        const cond = checkCondition(f.showIf, `${path}.showIf`, available)
        if (cond) field.showIf = cond
        if (field.required && cond) warnings.push({ path: `${path}.required`, message: '有條件的必填欄位：只有在顯示時才必填' })
      }
      seen.set(f.key, field)
      out.push(field)
    })
    return out
  }

  const respondent = cleanFields(s.respondent, 'respondent')
  const respondentMap = new Map(respondent.map(f => [f.key, f]))

  const groups: FormGroup[] = []
  const groupKeys = new Set<string>()
  ;(Array.isArray(s.groups) ? s.groups : []).forEach((raw, gi) => {
    const path = `groups[${gi}]`
    const g = (raw && typeof raw === 'object' ? raw : {}) as Partial<FormGroup> & Record<string, unknown>
    if (typeof g.key !== 'string' || !KEY_RE.test(g.key)) { err(`${path}.key`, '區塊代號不合法'); return }
    if (groupKeys.has(g.key)) { err(`${path}.key`, `區塊代號 ${g.key} 重複了`); return }
    groupKeys.add(g.key)
    const gTitle = cleanText(g.title, false)
    if (!gTitle) err(`${path}.title`, '每個區塊都需要標題（也是試算表分頁的名稱）')
    const fields = cleanFields(g.fields, `${path}.fields`, respondentMap)
    if (!fields.some(f => !isBlock(f))) err(`${path}.fields`, `「${gTitle}」至少要有一個作答欄位`)
    const min = Math.max(0, Math.min(MAX_GROUP_ITEMS, Math.trunc(Number(g.min) || 0)))
    const max = Math.max(Math.max(1, min), Math.min(MAX_GROUP_ITEMS, Math.trunc(Number(g.max) || MAX_GROUP_ITEMS)))
    const keys = new Set(fields.map(f => f.key))
    const group: FormGroup = {
      key: g.key,
      title: gTitle,
      itemLabel: cleanText(g.itemLabel, false) || '第 {n} 筆',
      addLabel: cleanText(g.addLabel, false) || '再加一筆',
      min,
      max,
      fields
    }
    const desc = cleanText(g.description, true)
    if (desc) group.description = desc
    const carry = (Array.isArray(g.carryOver) ? g.carryOver : []).filter(k => keys.has(k))
    if (carry.length) group.carryOver = carry
    if (g.optional) group.optional = true
    if (g.showIf !== undefined && g.showIf !== null) {
      const available = new Map<string, FormField>()
      for (const [k, v] of respondentMap) available.set(`respondent.${k}`, v)
      const cond = checkCondition(g.showIf, `${path}.showIf`, available)
      if (cond) group.showIf = cond
    }
    groups.push(group)
  })
  if (Array.isArray(s.groups) && !groups.length && !errors.length) err('groups', '至少要有一個區塊')
  if (groups.length > 12) err('groups', '區塊最多 12 個')

  const themeCheck = validateTheme(s.theme)
  errors.push(...themeCheck.errors)
  warnings.push(...themeCheck.warnings)

  const labels: FormLabels = {}
  if (s.labels && typeof s.labels === 'object') {
    for (const k of ['submit', 'done', 'again', 'remove', 'counter', 'respondent'] as const) {
      const v = cleanText((s.labels as Record<string, unknown>)[k], false)
      if (v) labels[k] = v.slice(0, 40)
    }
  }

  const schema: FormSchema = {
    version: 2,
    title,
    meta: (Array.isArray(s.meta) ? s.meta : [])
      .map(m => ({ label: cleanText(m?.label, false), value: cleanText(m?.value, false) }))
      .filter(m => m.label && m.value)
      .slice(0, 8),
    chips: (Array.isArray(s.chips) ? s.chips : []).map(c => cleanText(c, false)).filter(Boolean).slice(0, 16),
    respondent,
    groups
  }
  const kicker = cleanText(s.kicker, false)
  if (kicker) schema.kicker = kicker
  const intro = cleanText(s.intro, true)
  if (intro) schema.intro = intro
  const thanks = cleanText(s.thanks, true)
  if (thanks) schema.thanks = thanks
  if (Object.keys(labels).length) schema.labels = labels
  if (themeCheck.theme && s.theme) schema.theme = themeCheck.theme

  const known = new Set(['version', 'kicker', 'title', 'intro', 'meta', 'chips', 'respondent', 'groups', 'thanks', 'labels', 'theme'])
  for (const k of Object.keys(s)) if (!known.has(k)) warnings.push({ path: k, message: `不認得的欄位「${k}」，已忽略` })

  return { ok: errors.length === 0, schema: errors.length ? undefined : schema, errors, warnings }
}

/** 舊介面：只回傳第一個錯誤 */
export function validateSchema(input: unknown): { ok: true, schema: FormSchema } | { ok: false, error: string } {
  const r = checkSchema(input)
  if (r.ok && r.schema) return { ok: true, schema: r.schema }
  const e = r.errors[0]
  return { ok: false, error: e ? (e.path ? `${e.path}：${e.message}` : e.message) : 'schema 格式錯誤' }
}

/** 產生新的欄位代號（後台編輯器新增欄位時用） */
export function newKey(prefix = 'f'): string {
  const rand = Math.random().toString(36).slice(2, 8)
  return `${prefix}_${rand}`
}
