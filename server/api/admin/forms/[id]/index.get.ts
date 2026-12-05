export default defineEventHandler((event) => {
  requireAdmin(event)
  const form = requireForm(event)
  const ev = getEvent(form.eventId)!
  return { ...form, accepting: isAccepting(form), event: { id: ev.id, slug: ev.slug, title: ev.title, theme: ev.theme, status: ev.status } }
})
