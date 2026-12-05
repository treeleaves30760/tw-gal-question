import { createError, getRouterParam, type H3Event } from 'h3'

export function idParam(event: H3Event, name = 'id'): number {
  const id = Number(getRouterParam(event, name))
  if (!Number.isSafeInteger(id) || id <= 0) throw createError({ statusCode: 400, message: '編號不正確' })
  return id
}

export function requireForm(event: H3Event) {
  const form = getForm(idParam(event))
  if (!form) throw createError({ statusCode: 404, message: '找不到這份表單' })
  return form
}

export function requireEvent(event: H3Event) {
  const row = getEvent(idParam(event))
  if (!row) throw createError({ statusCode: 404, message: '找不到這個活動' })
  return row
}

/** v1 API：活動用網址代號或數字編號都可以 */
export function eventFromParam(event: H3Event, ctx: TokenCtx) {
  const ref = String(getRouterParam(event, 'event') ?? '')
  const row = /^\d+$/.test(ref) ? getEvent(Number(ref)) : getEventBySlug(ref)
  if (!row) throw createError({ statusCode: 404, message: `找不到活動「${ref}」` })
  assertEventAccess(ctx, row.id)
  return row
}

export function formFromParam(event: H3Event, ctx: TokenCtx) {
  const ev = eventFromParam(event, ctx)
  const ref = String(getRouterParam(event, 'form') ?? '')
  const form = /^\d+$/.test(ref) ? getForm(Number(ref)) : getFormByPath(ev.slug, ref)
  if (!form || form.eventId !== ev.id) throw createError({ statusCode: 404, message: `活動「${ev.slug}」底下沒有表單「${ref}」` })
  return { event: ev, form }
}
