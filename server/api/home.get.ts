/** 平台首頁：進行中的活動與它們開放中的表單 */
export default defineEventHandler((event) => {
  const isAdmin = Boolean(currentAdmin(event))
  const events = listEvents({ statuses: ['live', 'archived'] }).map(e => publicEvent(e))
  return { events, isAdmin }
})
