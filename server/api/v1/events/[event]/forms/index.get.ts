export default defineEventHandler((event) => {
  const ctx = requireToken(event, 'read')
  return v1Event(eventFromParam(event, ctx)).forms
})
