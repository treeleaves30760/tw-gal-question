import { createHash } from 'node:crypto'
import { isBlankItem, validateSubmission, type Answers, type FormField } from '#shared/schema'

const MAX_BODY = 768 * 1024

export default defineEventHandler(async (event) => {
  enforceSameOrigin(event)
  // 兩層限流：短時間爆量閘與每小時總量。一次投稿本來就能帶很多題，正常使用碰不到這個上限。
  enforceRateLimit(event, 'submit:burst', 6, 60_000)
  enforceRateLimit(event, 'submit:hour', 40, 3_600_000)

  const isAdmin = Boolean(currentAdmin(event))
  const { event: ev, form } = resolvePublic(String(getRouterParam(event, 'event') ?? ''), String(getRouterParam(event, 'form') ?? ''), isAdmin)
  if (!form || ev.status === 'archived' || !isAccepting(form)) {
    // 主辦在預覽草稿時可以試送，但不會寫入
    if (!(form && isAdmin && form.status === 'draft')) throw createError({ statusCode: 410, message: '這份表單已經截止，謝謝你的熱情！' })
  }

  const body = await readLimitedJson(event, MAX_BODY)

  // 蜜罐：真人看不到這個欄位，有填的幾乎都是機器人。回成功讓它以為得手，免得它換招。
  if (typeof body.website === 'string' && body.website.trim()) {
    return { ok: true, count: 0 }
  }

  // 選填群組裡完全沒填的空卡片直接略過，不算錯誤
  const groupsIn = (body.groups && typeof body.groups === 'object' ? body.groups : {}) as Record<string, unknown>
  const groups: Record<string, Answers[]> = {}
  for (const group of form!.schema.groups) {
    const list = Array.isArray(groupsIn[group.key]) ? groupsIn[group.key] as Answers[] : []
    groups[group.key] = group.min === 0 ? list.filter(item => !isBlankItem(group, item ?? {})) : list
  }

  // 附件：必須是這份表單、這個欄位剛上傳而且還沒被別的投稿認領的檔案
  const pending = new Set<string>()
  const checkUpload = (id: string, field: FormField) => {
    const u = getUpload(id)
    const ok = Boolean(u && u.kind === 'attachment' && u.form_id === form!.id && u.field_key === field.key && u.submission_id === null)
    if (!ok) return '檔案已失效，請重新上傳'
    pending.add(id)
    return null
  }
  const result = validateSubmission(form!.schema, { respondent: body.respondent, groups }, { checkUpload })
  if (!result.ok) {
    throw createError({ statusCode: 422, message: '有欄位還沒填好', data: { errors: result.errors } })
  }
  const perGroup = Object.fromEntries(Object.entries(result.clean.groups).map(([k, v]) => [k, v.length]))
  const count = Object.values(perGroup).reduce((s, n) => s + n, 0)
  if (form!.status === 'draft') return { ok: true, preview: true, count, perGroup }

  const salt = String(useRuntimeConfig(event).sourceSalt || 'gal-question')
  const source = createHash('sha256').update(`${salt}:${clientRateKey(event)}`).digest('hex').slice(0, 16)
  const { submissionId } = insertSubmission(form!.id, result.clean.respondent, result.clean.groups, source, [...pending])
  return { ok: true, id: submissionId, count, perGroup }
})
