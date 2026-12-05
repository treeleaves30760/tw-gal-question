import { createError } from 'h3'
import type { FormRow } from './db'

export function publicForm(form: FormRow | null) {
  if (!form) throw createError({ statusCode: 404, message: '找不到這份徵集' })
  return { slug: form.slug, title: form.title, status: form.status, schema: form.schema }
}
