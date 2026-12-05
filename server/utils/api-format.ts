import {
  CONDITION_OPS, CONDITION_OP_LABELS, FIELD_TYPES, FIELD_TYPE_LABELS, FILE_ACCEPT_LABELS, MAX_FILES, MAX_FILE_MB, MAX_GROUP_ITEMS
} from '#shared/schema'
import { FONTS, PRESET_FONTS, PRESET_KEYS, THEME_PRESETS, MAX_CSS } from '#shared/theme'
import { FORM_TEMPLATES } from '#shared/presets'
import { ITEM_STATUSES } from '#shared/status'

/** GET /api/v1/format：給 AI 讀的表單格式說明；跟實際檢查用的常數同源，不會過期 */
export function apiFormat() {
  return {
    schemaVersion: 2,
    fieldTypes: FIELD_TYPES.map(t => ({ type: t, label: FIELD_TYPE_LABELS[t] })),
    fieldProps: {
      common: ['key（英文小寫開頭，a-z0-9_，≤32 字，同一層不可重複）', 'label', 'help', 'required', 'showIf'],
      text: ['placeholder', 'maxLength（預設 200）'],
      textarea: ['placeholder', 'maxLength（預設 4000）', 'rows'],
      select_radio_checkbox: ['options: [{ value, label, hint?, other? }]（other: true 會多一格「其他」說明，用 otherLabel 改提示）'],
      number: ['min', 'max', 'step', 'unit', 'placeholder'],
      scale: ['min（0 或 1）', 'max（2–10）', 'minLabel', 'maxLabel'],
      rating: ['max（3–10，預設 5）'],
      date: [],
      email: ['placeholder'],
      url: ['placeholder'],
      file: [`accept: ${Object.keys(FILE_ACCEPT_LABELS).join(' | ')}`, `maxFiles（1–${MAX_FILES}）`, `maxSizeMB（1–${MAX_FILE_MB}）`],
      heading: ['label 是小標題，help 是副標'],
      note: ['help 是說明文字（必填），label 可留空'],
      image: ['image（素材編號，先用 POST /api/v1/assets 上傳）', 'alt（替代文字，請一定要寫）', 'label 當圖說']
    },
    conditions: {
      ops: CONDITION_OPS.map(op => ({ op, label: CONDITION_OP_LABELS[op] })),
      shape: '{ field, op, value? } | { all: [...] } | { any: [...] } | { not: {...} }',
      rules: [
        '只能引用排在前面的欄位（同一群組內），或用 respondent.<key> 引用投稿人欄位',
        '群組本身也可以有 showIf，但只能引用 respondent.*',
        'in / notIn 的 value 是陣列；filled / empty 不需要 value；gt/gte/lt/lte 只能用在數字、刻度、評分'
      ]
    },
    group: {
      props: ['key', 'title', 'description', 'itemLabel（{n} 會換成編號）', 'addLabel', 'min（0＝選填）', `max（≤${MAX_GROUP_ITEMS}）`, 'carryOver（新增下一筆時沿用的欄位）', 'showIf', 'fields'],
      note: 'max 為 1 的群組顯示成單一區塊；max 大於 1 時填表的人可以一直加卡片'
    },
    form: {
      props: ['title', 'kicker（標題上方小字）', 'intro', 'meta: [{ label, value }]', 'chips: [string]', 'respondent: [欄位]', 'groups: [群組]（1–12 個）', 'thanks', 'labels', 'theme（覆蓋活動的主題）'],
      labels: ['submit（可用 {n}）', 'done（可用 {n}）', 'again', 'remove', 'counter', 'respondent']
    },
    theme: {
      presets: PRESET_KEYS.map(k => ({ key: k, ...THEME_PRESETS[k], fonts: PRESET_FONTS[k] })),
      fonts: Object.entries(FONTS).map(([key, f]) => ({ key, label: f.label })),
      props: ['preset', 'scheme: auto | light | dark', 'accent / paper / ink（#rrggbb）', 'displayFont / bodyFont（字體代號）', 'cover（素材編號）', 'coverAlt', 'density: comfortable | compact', `css（自訂 CSS，≤${MAX_CSS} 字，自動限定在表單範圍內）`],
      css: '不能用 @import、@font-face、expression()、javascript:、< 字元；url() 只能指向 /api/assets/<id> 或 data:image。可用的 CSS 變數：--paper --paper-hi --ink --pencil --rule --red（重點色）--serif --sans',
      classes: ['.gq-form 整份表單', '.gq-head 標題區', '.gq-section 一個區塊', '.gq-card 一筆卡片', '.gq-field 一個欄位', '.gq-submit 送出列']
    },
    templates: Object.entries(FORM_TEMPLATES).map(([key, t]) => ({ key, label: t.label })),
    itemStatuses: ITEM_STATUSES.map(s => ({ value: s.value, label: s.label })),
    urls: {
      event: '/<活動代號>',
      form: '/<活動代號>/<表單代號>',
      slugRule: '英文小寫、數字、連字號，1–48 字'
    }
  }
}
