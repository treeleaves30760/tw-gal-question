import { createError } from 'h3'

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/
const RESERVED = new Set(['admin', 'api', 'f', '_nuxt', 'health'])

export function assertSlug(value: unknown): string {
  const slug = String(value ?? '').trim().toLowerCase()
  if (!SLUG_RE.test(slug) || RESERVED.has(slug)) {
    throw createError({ statusCode: 400, message: '網址代號只能用英文小寫、數字與連字號（2–48 字）' })
  }
  return slug
}
