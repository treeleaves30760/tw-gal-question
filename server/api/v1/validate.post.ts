import { checkSchema } from '#shared/schema'
import { validateTheme } from '#shared/theme'

/** 只檢查不存檔：{ schema } 檢查表單，{ theme } 檢查主題 */
export default defineEventHandler(async (event) => {
  requireToken(event, 'read')
  const body = await readLimitedJson(event, 256 * 1024)
  if (body.theme !== undefined && body.schema === undefined) {
    const t = validateTheme(body.theme)
    return { ok: t.errors.length === 0, errors: t.errors, warnings: t.warnings, theme: t.theme }
  }
  const r = checkSchema(body.schema ?? body)
  return { ok: r.ok, errors: r.errors, warnings: r.warnings, schema: r.schema }
})
