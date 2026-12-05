import { validateSchema, type FormSchema } from '#shared/schema'
import { HUANGJUAN_2027 } from '#shared/presets'

const BLANK: FormSchema = {
  version: 1,
  title: '新的徵集',
  intro: '',
  meta: [],
  chips: [],
  respondent: [{ key: 'nickname', label: '暱稱', type: 'text', required: true, maxLength: 40 }],
  groups: [{
    key: 'items',
    title: '回應',
    itemLabel: '第 {n} 筆',
    addLabel: '再加一筆',
    min: 1,
    max: 30,
    fields: [{ key: 'content', label: '內容', type: 'textarea', required: true }]
  }]
}

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readLimitedJson(event, 4096)
  const slug = assertSlug(body.slug)
  if (getFormBySlug(slug)) throw createError({ statusCode: 409, message: '這個網址代號已經被用了' })

  let base: FormSchema = BLANK
  if (body.from === 'huangjuan') base = HUANGJUAN_2027
  else if (body.from) {
    const source = getForm(Number(body.from))
    if (!source) throw createError({ statusCode: 404, message: '找不到要複製的表單' })
    base = source.schema
  }
  const checked = validateSchema({ ...structuredClone(base), title: String(body.title || base.title) })
  if (!checked.ok) throw createError({ statusCode: 400, message: checked.error })
  const id = createForm(useDb(), slug, checked.schema)
  // 新表單預設關閉，編輯完再開放，免得半成品被人看到
  useDb().prepare("UPDATE forms SET status = 'closed' WHERE id = ?").run(id)
  return { id }
})
