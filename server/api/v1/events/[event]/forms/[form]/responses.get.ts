/** 回應列表。query：group、status、since（ISO 時間）、after（上次最後的編號）、limit（≤5000） */
export default defineEventHandler((event) => {
  const ctx = requireToken(event, 'read')
  const { form } = formFromParam(event, ctx)
  const q = getQuery(event)
  const limit = Math.min(5000, Math.max(1, Number(q.limit) || 1000))
  const items = listItems(form.id, {
    group: q.group ? String(q.group) : undefined,
    status: q.status ? String(q.status) : undefined,
    since: q.since ? String(q.since) : undefined,
    afterId: q.after ? Number(q.after) : undefined,
    limit: limit + 1
  })
  const files = attachmentsBySubmission(form.id)
  const base = String(useRuntimeConfig(event).public.appUrl).replace(/\/$/, '')
  const page = items.slice(0, limit)
  return {
    form: { id: form.id, slug: form.slug, title: form.title },
    count: page.length,
    next: items.length > limit ? page[page.length - 1]!.id : null,
    items: page.map(i => itemView(form, i, files, id => `${base}/api/admin/uploads/${id}`))
  }
})
