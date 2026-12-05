/** 後台審稿狀態。trashed 不會真的刪掉資料列，免得試算表裡指向它的公式整排位移。 */
export const ITEM_STATUSES = [
  { value: 'pending', label: '待審', tone: 'ink' },
  { value: 'accepted', label: '採用', tone: 'green' },
  { value: 'maybe', label: '保留', tone: 'amber' },
  { value: 'revise', label: '待修改', tone: 'blue' },
  { value: 'duplicate', label: '重複', tone: 'muted' },
  { value: 'rejected', label: '不採用', tone: 'red' },
  { value: 'trashed', label: '垃圾桶', tone: 'muted' }
] as const

export type ItemStatus = typeof ITEM_STATUSES[number]['value']
export const STATUS_VALUES = ITEM_STATUSES.map(s => s.value) as string[]
export const statusLabel = (value: string) => ITEM_STATUSES.find(s => s.value === value)?.label ?? value
export const statusFromLabel = (label: string) => ITEM_STATUSES.find(s => s.label === label.trim() || s.value === label.trim())?.value
