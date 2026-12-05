import { createHash } from 'node:crypto'
import { isBlankItem, validateSubmission, type Answers } from '#shared/schema'

const MAX_BODY = 768 * 1024

export default defineEventHandler(async (event) => {
  enforceSameOrigin(event)
  // 兩層限流：短時間爆量閘與每小時總量。一次投稿本來就能帶很多題，正常使用碰不到這個上限。
  enforceRateLimit(event, 'submit:burst', 6, 60_000)
  enforceRateLimit(event, 'submit:hour', 40, 3_600_000)

  const form = getFormBySlug(String(getRouterParam(event, 'slug') || ''))
  if (!form) throw createError({ statusCode: 404, message: '找不到這份徵集' })
  if (form.status !== 'open') throw createError({ statusCode: 410, message: '這份徵集已經截止，謝謝你的熱情！' })

  const body = await readLimitedJson(event, MAX_BODY)

  // 蜜罐：真人看不到這個欄位，有填的幾乎都是機器人。回成功讓它以為得手，免得它換招。
  if (typeof body.website === 'string' && body.website.trim()) {
    return { ok: true, count: 0 }
  }

  // 選填群組裡完全沒填的空卡片直接略過，不算錯誤
  const groupsIn = (body.groups && typeof body.groups === 'object' ? body.groups : {}) as Record<string, unknown>
  const groups: Record<string, Answers[]> = {}
  for (const group of form.schema.groups) {
    const list = Array.isArray(groupsIn[group.key]) ? groupsIn[group.key] as Answers[] : []
    groups[group.key] = group.min === 0 ? list.filter(item => !isBlankItem(group, item ?? {})) : list
  }

  const result = validateSubmission(form.schema, { respondent: body.respondent, groups })
  if (!result.ok) {
    throw createError({ statusCode: 422, message: '有欄位還沒填好', data: { errors: result.errors } })
  }

  const salt = String(useRuntimeConfig(event).sourceSalt || 'gal-question')
  const source = createHash('sha256').update(`${salt}:${clientRateKey(event)}`).digest('hex').slice(0, 16)
  const { submissionId, count } = insertSubmission(form.id, result.clean.respondent, result.clean.groups, source)
  const perGroup = Object.fromEntries(Object.entries(result.clean.groups).map(([k, v]) => [k, v.length]))
  return { ok: true, id: submissionId, count, perGroup }
})
