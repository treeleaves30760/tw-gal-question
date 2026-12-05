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
