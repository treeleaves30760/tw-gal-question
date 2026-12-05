export default defineEventHandler((event) => {
  const ctx = requireToken(event, 'read')
  const ev = ctx.eventId ? getEvent(ctx.eventId) : null
  return {
    ok: true,
    token: { name: ctx.name, scope: ctx.scope, event: ev ? ev.slug : null },
    baseUrl: useRuntimeConfig(event).public.appUrl,
    endpoints: [
      'GET /api/v1/format',
      'GET|POST /api/v1/events',
      'GET|PATCH /api/v1/events/:event',
      'GET|POST /api/v1/events/:event/forms',
      'GET|PATCH /api/v1/events/:event/forms/:form',
      'GET /api/v1/events/:event/forms/:form/responses',
      'GET /api/v1/events/:event/forms/:form/summary',
      'POST /api/v1/validate',
      'POST /api/v1/assets',
      'PATCH /api/v1/items/:id'
    ]
  }
})
