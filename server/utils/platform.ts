import { createError } from 'h3'
import {
  checkSchema, cleanText, displayAnswer, groupVisible, inputFields, isNumeric, hasOptions, otherKey, visibleFields,
  type FormSchema, type MetaPair, type FormField, type Answers
} from '#shared/schema'
import { validateTheme, mergeTheme, type Issue, type ThemeSpec } from '#shared/theme'
import { FORM_TEMPLATES, type TemplateKey } from '#shared/presets'
import { ITEM_STATUSES } from '#shared/status'

/**
 * 活動與表單的商業邏輯。後台（登入）與 API（token）共用這一份，
 * 所以兩邊的檢查、錯誤訊息、預設值永遠一致。
 */

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/
const RESERVED = new Set(['admin', 'api', 'f', 'e', 'p', '_nuxt', 'health', 'assets', 'new', 'login', 'robots', 'sitemap', 'favicon'])

export function checkSlug(value: unknown, what: 'event' | 'form'): string {
  const slug = String(value ?? '').trim().toLowerCase()
  if (!SLUG_RE.test(slug) || (what === 'event' && RESERVED.has(slug))) {
    throw createError({
      statusCode: 400,
      message: `${what === 'event' ? '活動' : '表單'}網址代號只能用英文小寫、數字與連字號（1–48 字，頭尾不能是連字號）${what === 'event' ? '，也不能用 admin、api 等保留字' : ''}`
    })
  }
  return slug
}

const invalid = (errors: Issue[], warnings: Issue[] = []) =>
  createError({ statusCode: 400, message: errors.map(e => (e.path ? `${e.path}：${e.message}` : e.message)).join('；'), data: { errors, warnings } })

export function cleanMeta(input: unknown): MetaPair[] {
  return (Array.isArray(input) ? input : [])
    .map(m => ({ label: cleanText(m?.label, false).slice(0, 20), value: cleanText(m?.value, false).slice(0, 120) }))
    .filter(m => m.label && m.value)
    .slice(0, 8)
}

const EVENT_STATUSES = ['draft', 'live', 'archived'] as const
const FORM_STATUSES = ['draft', 'open', 'closed'] as const

function parseClosesAt(v: unknown): string | null {
  if (v === null || v === '' || v === undefined) return null
  const d = new Date(String(v))
  if (Number.isNaN(d.getTime())) throw createError({ statusCode: 400, message: 'closesAt 要是日期時間，例如 2027-02-10T23:59:00+08:00' })
  return d.toISOString()
}

/* ───────── 活動 ───────── */

export function createEventFromBody(body: Record<string, unknown>) {
  const slug = checkSlug(body.slug, 'event')
  if (getEventBySlug(slug)) throw createError({ statusCode: 409, message: `活動網址 /${slug} 已經被用了` })
  const title = cleanText(body.title, false).slice(0, 80)
  if (!title) throw createError({ statusCode: 400, message: '活動需要名稱' })
  const theme = validateTheme(body.theme ?? { preset: 'minimal' })
  if (theme.errors.length) throw invalid(theme.errors, theme.warnings)
  const status = EVENT_STATUSES.includes(body.status as never) ? body.status as typeof EVENT_STATUSES[number] : 'draft'
  const id = addEvent(useDb(), {
    slug, title, summary: cleanText(body.summary, true).slice(0, 2000), meta: cleanMeta(body.meta), theme: theme.theme, status
  })
  return { event: getEvent(id)!, warnings: theme.warnings }
}

export function patchEvent(event: EventRow, body: Record<string, unknown>) {
  const db = useDb()
  let warnings: Issue[] = []
  db.transaction(() => {
    if (body.slug !== undefined && body.slug !== event.slug) {
      const slug = checkSlug(body.slug, 'event')
      if (getEventBySlug(slug)) throw createError({ statusCode: 409, message: `活動網址 /${slug} 已經被用了` })
      db.prepare('UPDATE events SET slug = ? WHERE id = ?').run(slug, event.id)
    }
    if (body.title !== undefined) {
      const title = cleanText(body.title, false).slice(0, 80)
      if (!title) throw createError({ statusCode: 400, message: '活動需要名稱' })
      db.prepare('UPDATE events SET title = ? WHERE id = ?').run(title, event.id)
    }
    if (body.summary !== undefined) db.prepare('UPDATE events SET summary = ? WHERE id = ?').run(cleanText(body.summary, true).slice(0, 2000), event.id)
    if (body.meta !== undefined) db.prepare('UPDATE events SET meta_json = ? WHERE id = ?').run(JSON.stringify(cleanMeta(body.meta)), event.id)
    if (body.theme !== undefined) {
      const theme = validateTheme(body.theme)
      if (theme.errors.length) throw invalid(theme.errors, theme.warnings)
      warnings = theme.warnings
      db.prepare('UPDATE events SET theme_json = ? WHERE id = ?').run(JSON.stringify(theme.theme ?? { preset: 'minimal' }), event.id)
    }
    if (body.status !== undefined) {
      if (!EVENT_STATUSES.includes(body.status as never)) throw createError({ statusCode: 400, message: 'status 只能是 draft、live、archived' })
      db.prepare('UPDATE events SET status = ? WHERE id = ?').run(body.status, event.id)
    }
    if (body.position !== undefined && Number.isFinite(Number(body.position))) db.prepare('UPDATE events SET position = ? WHERE id = ?').run(Math.trunc(Number(body.position)), event.id)
    db.prepare("UPDATE events SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(event.id)
  })()
  return { event: getEvent(event.id)!, warnings }
}

/* ───────── 表單 ───────── */

export function createFormFromBody(event: EventRow, body: Record<string, unknown>) {
  const slug = checkSlug(body.slug, 'form')
  if (getFormByPath(event.slug, slug)) throw createError({ statusCode: 409, message: `這個活動已經有 /${event.slug}/${slug} 了` })
  let base: unknown
  if (body.schema !== undefined) base = body.schema
  else if (body.copyFrom !== undefined) {
    const source = getForm(Number(body.copyFrom))
    if (!source) throw createError({ statusCode: 404, message: '找不到要複製的表單' })
    base = source.schema
  } else {
    const key = (body.template ?? 'blank') as TemplateKey
    if (!(key in FORM_TEMPLATES)) throw createError({ statusCode: 400, message: `沒有「${String(body.template)}」這個範本；可用：${Object.keys(FORM_TEMPLATES).join('、')}` })
    base = structuredClone(FORM_TEMPLATES[key].schema)
  }
  const draft = { ...(structuredClone(base) as Record<string, unknown>) }
  if (body.title !== undefined && cleanText(body.title, false)) draft.title = body.title
  const checked = checkSchema(draft)
  if (!checked.ok || !checked.schema) throw invalid(checked.errors, checked.warnings)
  const status = body.status === undefined ? 'draft' : body.status
  if (!FORM_STATUSES.includes(status as never)) throw createError({ statusCode: 400, message: 'status 只能是 draft、open、closed' })
  const id = createForm(useDb(), event.id, slug, checked.schema, status as typeof FORM_STATUSES[number], parseClosesAt(body.closesAt))
  return { form: getForm(id)!, warnings: checked.warnings }
}

export function patchForm(form: FormRow, body: Record<string, unknown>) {
  const db = useDb()
  let warnings: Issue[] = []
  db.transaction(() => {
    if (body.slug !== undefined && body.slug !== form.slug) {
      const slug = checkSlug(body.slug, 'form')
      if (getFormByPath(form.eventSlug, slug)) throw createError({ statusCode: 409, message: `這個活動已經有 /${form.eventSlug}/${slug} 了` })
      db.prepare('UPDATE forms SET slug = ? WHERE id = ?').run(slug, form.id)
    }
    if (body.status !== undefined) {
      if (!FORM_STATUSES.includes(body.status as never)) throw createError({ statusCode: 400, message: 'status 只能是 draft、open、closed' })
      db.prepare('UPDATE forms SET status = ? WHERE id = ?').run(body.status, form.id)
    }
    if (body.closesAt !== undefined) db.prepare('UPDATE forms SET closes_at = ? WHERE id = ?').run(parseClosesAt(body.closesAt), form.id)
    if (body.position !== undefined && Number.isFinite(Number(body.position))) db.prepare('UPDATE forms SET position = ? WHERE id = ?').run(Math.trunc(Number(body.position)), form.id)
    if (body.schema !== undefined) {
      const checked = checkSchema(body.schema)
      if (!checked.ok || !checked.schema) throw invalid(checked.errors, checked.warnings)
      warnings = checked.warnings
      // 已經有投稿的欄位被刪掉時提醒：資料還在，但試算表不再顯示
      const before = new Set(form.schema.groups.flatMap(g => g.fields.map(f => `${g.key}.${f.key}`)))
      const after = new Set(checked.schema.groups.flatMap(g => g.fields.map(f => `${g.key}.${f.key}`)))
      const removed = [...before].filter(k => !after.has(k))
      const count = (db.prepare('SELECT COUNT(*) AS n FROM submissions WHERE form_id = ?').get(form.id) as { n: number }).n
      if (removed.length && count) warnings.push({ path: 'groups', message: `已經有 ${count} 份投稿，移除的欄位（${removed.join('、')}）資料還在資料庫，但試算表不再顯示` })
      db.prepare('UPDATE forms SET schema_json = ?, title = ? WHERE id = ?').run(JSON.stringify(checked.schema), checked.schema.title, form.id)
      syncResponseTabs(db, form.id, checked.schema)
    }
    db.prepare("UPDATE forms SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(form.id)
  })()
  return { form: getForm(form.id)!, warnings }
}

/* ───────── 公開給前台的資料 ───────── */

export function resolvedTheme(event: EventRow, form?: FormRow): ThemeSpec {
  return mergeTheme(event.theme, form?.schema.theme)
}

/** 活動頁看得到的表單：草稿不出現 */
export function publicEvent(event: EventRow, opts: { preview?: boolean } = {}) {
  const forms = listEventForms(event.id).filter(f => opts.preview || f.status !== 'draft')
  return {
    slug: event.slug,
    title: event.title,
    summary: event.summary,
    meta: event.meta,
    theme: event.theme,
    status: event.status,
    preview: Boolean(opts.preview && event.status !== 'live'),
    forms: forms.map(f => ({
      slug: f.slug,
      title: f.title,
      kicker: f.schema.kicker ?? '',
      intro: f.schema.intro ?? '',
      accepting: isAccepting(f),
      draft: f.status === 'draft',
      closesAt: f.closesAt
    }))
  }
}

export function publicForm(form: FormRow, event: EventRow, opts: { preview?: boolean } = {}) {
  return {
    id: form.id,
    slug: form.slug,
    title: form.title,
    // 主辦預覽草稿時當作收件中，才能試填（送出不會存檔）
    status: isAccepting(form) || (opts.preview && form.status === 'draft') ? 'open' as const : 'closed' as const,
    draft: form.status === 'draft',
    preview: Boolean(opts.preview && (form.status === 'draft' || event.status !== 'live')),
    closesAt: form.closesAt,
    schema: form.schema,
    theme: resolvedTheme(event, form),
    event: { slug: event.slug, title: event.title }
  }
}

/** 公開路徑解析：草稿活動與草稿表單只有登入的主辦看得到（會標示為預覽） */
export function resolvePublic(eventSlug: string, formSlug: string | null, isAdmin: boolean) {
  const event = getEventBySlug(eventSlug)
  const notFound = () => createError({ statusCode: 404, message: '找不到這個活動或表單，網址可能打錯了' })
  if (!event) throw notFound()
  if (event.status !== 'live' && !isAdmin) throw notFound()
  if (formSlug === null) return { event, form: null }
  const form = getFormByPath(eventSlug, formSlug)
  if (!form || (form.status === 'draft' && !isAdmin)) throw notFound()
  return { event, form }
}

/* ───────── 回應的檢視與彙整（後台與 API 共用） ───────── */

export function attachmentsBySubmission(formId: number) {
  const map = new Map<number, ReturnType<typeof uploadsForForm>>()
  for (const u of uploadsForForm(formId)) {
    const list = map.get(u.submissionId) ?? []
    list.push(u)
    map.set(u.submissionId, list)
  }
  return map
}

export function itemView(form: FormRow, item: ItemRow, files: ReturnType<typeof attachmentsBySubmission>, fileUrl: (id: string) => string) {
  const group = form.schema.groups.find(g => g.key === item.groupKey)
  const label = (fields: FormField[], answers: Answers) => Object.fromEntries(inputFields(fields).filter(f => answers[f.key] !== undefined).map(f => [f.key, displayAnswer(f, answers)]))
  const own = files.get(item.submissionId) ?? []
  const fileFields = [...form.schema.respondent, ...(group?.fields ?? [])].filter(f => f.type === 'file')
  return {
    id: item.id,
    submissionId: item.submissionId,
    group: item.groupKey,
    createdAt: item.createdAt,
    status: item.status,
    statusLabel: ITEM_STATUSES.find(s => s.value === item.status)?.label ?? item.status,
    note: item.note,
    updatedAt: item.updatedAt,
    updatedBy: item.updatedBy,
    respondent: label(form.schema.respondent, item.respondent),
    answers: label(group?.fields ?? [], item.data),
    raw: { respondent: item.respondent, answers: item.data },
    files: Object.fromEntries(fileFields.map((f) => {
      const ids = [...(Array.isArray(item.data[f.key]) ? item.data[f.key] as string[] : []), ...(Array.isArray(item.respondent[f.key]) ? item.respondent[f.key] as string[] : [])]
      return [f.key, own.filter(u => ids.includes(u.id)).map(u => ({ id: u.id, name: u.name, mime: u.mime, size: u.size, width: u.width, height: u.height, url: fileUrl(u.id) }))]
    }).filter(([, list]) => (list as unknown[]).length))
  }
}

type Stat = Record<string, unknown>

function fieldStats(field: FormField, values: (Answers)[]): Stat {
  const base: Stat = { key: field.key, label: field.label, type: field.type }
  const present = values.filter(a => {
    const v = a[field.key]
    return Array.isArray(v) ? v.length > 0 : v !== undefined && String(v).trim() !== ''
  })
  base.answered = present.length
  if (hasOptions(field)) {
    const counts = new Map<string, number>()
    const others: string[] = []
    for (const a of present) {
      const v = a[field.key]
      for (const x of Array.isArray(v) ? v : [v as string]) counts.set(x, (counts.get(x) ?? 0) + 1)
      const o = a[otherKey(field.key)]
      if (typeof o === 'string' && o.trim()) others.push(o.trim())
    }
    base.options = (field.options ?? []).map(o => ({ value: o.value, label: o.label, count: counts.get(o.value) ?? 0 }))
    if (others.length) {
      const tally = new Map<string, number>()
      for (const o of others) tally.set(o, (tally.get(o) ?? 0) + 1)
      base.otherAnswers = [...tally].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([text, count]) => ({ text, count }))
    }
  } else if (isNumeric(field)) {
    const nums = present.map(a => Number(a[field.key])).filter(Number.isFinite).sort((a, b) => a - b)
    if (nums.length) {
      const sum = nums.reduce((s, x) => s + x, 0)
      const mid = nums.length >> 1
      Object.assign(base, {
        mean: Math.round((sum / nums.length) * 100) / 100,
        median: nums.length % 2 ? nums[mid] : (nums[mid - 1]! + nums[mid]!) / 2,
        min: nums[0],
        max: nums[nums.length - 1],
        sum
      })
      if (field.type !== 'number') {
        const lo = field.type === 'scale' ? field.min ?? 1 : 1
        const hi = field.max ?? 5
        base.distribution = Array.from({ length: hi - lo + 1 }, (_, i) => ({ value: lo + i, count: nums.filter(n => n === lo + i).length }))
      }
    }
  } else if (field.type === 'file') {
    base.files = present.reduce((s, a) => s + (Array.isArray(a[field.key]) ? (a[field.key] as string[]).length : 0), 0)
  } else if (field.type === 'date') {
    const ds = present.map(a => String(a[field.key])).sort()
    if (ds.length) Object.assign(base, { earliest: ds[0], latest: ds[ds.length - 1] })
  } else {
    const lens = present.map(a => [...String(a[field.key])].length)
    if (lens.length) base.averageLength = Math.round(lens.reduce((s, x) => s + x, 0) / lens.length)
  }
  return base
}

/** 每個欄位的統計：選項次數、數字平均與分布、有幾個人填 */
export function summarizeForm(form: FormRow, opts: { includeTrashed?: boolean } = {}) {
  const items = listItems(form.id).filter(i => opts.includeTrashed || i.status !== 'trashed')
  const submissions = new Map<number, Answers>()
  for (const i of items) submissions.set(i.submissionId, i.respondent)
  const statusCounts = (list: ItemRow[]) => Object.fromEntries(ITEM_STATUSES.map(s => [s.value, list.filter(i => i.status === s.value).length]).filter(([, n]) => n))
  return {
    form: { id: form.id, slug: form.slug, title: form.title, event: form.eventSlug },
    submissions: submissions.size,
    items: items.length,
    respondent: inputFields(form.schema.respondent).map(f => fieldStats(f, [...submissions.values()])),
    groups: form.schema.groups.map((g) => {
      const list = items.filter(i => i.groupKey === g.key)
      return {
        key: g.key,
        title: g.title,
        count: list.length,
        statuses: statusCounts(list),
        fields: inputFields(g.fields).map(f => fieldStats(f, list.map(i => i.data)))
      }
    })
  }
}

/** 給後台列表：活動、旗下表單與數字 */
export function adminEventView(event: EventRow) {
  const forms = listEventForms(event.id)
  const stats = formStats(forms.map(f => f.id))
  return {
    ...event,
    forms: forms.map(f => ({
      id: f.id,
      slug: f.slug,
      title: f.title,
      status: f.status,
      accepting: isAccepting(f),
      closesAt: f.closesAt,
      updatedAt: f.updatedAt,
      submissions: stats.get(f.id)?.submissions ?? 0,
      lastSubmissionAt: stats.get(f.id)?.last ?? null,
      groups: f.schema.groups.map(g => ({ key: g.key, title: g.title, count: stats.get(f.id)?.groups[g.key] ?? 0 }))
    }))
  }
}

/** 投稿人區塊可見性（伺服器驗證附件時用） */
export function visibleFileFields(schema: FormSchema, respondent: Answers) {
  const rv = visibleFields(schema.respondent, respondent)
  return { rv, groupVisible: (key: string) => { const g = schema.groups.find(x => x.key === key); return g ? groupVisible(g, respondent, rv) : false } }
}

/* ───────── v1 API 的輸出格式 ───────── */

export function v1Form(form: FormRow, withSchema = false) {
  const stats = formStats([form.id]).get(form.id)!
  const base = String(useRuntimeConfig().public.appUrl).replace(/\/$/, '')
  return {
    id: form.id,
    event: form.eventSlug,
    slug: form.slug,
    title: form.title,
    status: form.status,
    accepting: isAccepting(form),
    closesAt: form.closesAt,
    url: `${base}/${form.eventSlug}/${form.slug}`,
    adminUrl: `${base}/admin/forms/${form.id}`,
    submissions: stats.submissions,
    items: stats.groups,
    updatedAt: form.updatedAt,
    ...(withSchema ? { schema: form.schema } : {})
  }
}

export function v1Event(ev: EventRow) {
  const base = String(useRuntimeConfig().public.appUrl).replace(/\/$/, '')
  return {
    id: ev.id,
    slug: ev.slug,
    title: ev.title,
    summary: ev.summary,
    meta: ev.meta,
    theme: ev.theme,
    status: ev.status,
    url: `${base}/${ev.slug}`,
    updatedAt: ev.updatedAt,
    forms: listEventForms(ev.id).map(f => v1Form(f))
  }
}
