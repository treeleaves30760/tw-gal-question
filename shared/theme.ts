/**
 * 版面風格：每個活動頁、每份表單都可以有自己的長相。
 *
 * 三層由粗到細：
 * 1. preset：整套設計（配色、字體、裝飾、版面語彙），例如黃卷考卷、便箋、素白、夜橘海報
 * 2. tokens：在 preset 上微調重點色、紙色、墨色、字體、密度、封面圖
 * 3. css：自訂 CSS，只作用在表單範圍內（伺服器會檢查並限制寫法）
 */

export const THEME_PRESETS = {
  exam: { label: '黃卷考卷', description: '再生紙黃、油墨褐黑、紅筆批改；題目卡像考卷大題，選項用紅筆圈起來。' },
  letter: { label: '便箋', description: '米白信紙、紅色邊線與手寫感的楷體，語氣比較柔軟，適合心得、回饋、留言。' },
  minimal: { label: '素白', description: '白底黑字、無裝飾，資訊密度高，適合報名表與一般問卷。' },
  night: { label: '夜橘海報', description: '深藍夜色配橘色重點，大標題海報感，適合宣傳性的徵集。' }
} as const
export type ThemePreset = keyof typeof THEME_PRESETS
export const PRESET_KEYS = Object.keys(THEME_PRESETS) as ThemePreset[]

/** 可用字體（都是 Google Fonts 上有繁體中文字符的字體） */
export const FONTS = {
  'noto-sans': { label: '思源黑體', family: "'Noto Sans TC'", query: 'Noto+Sans+TC:wght@400;500;700' },
  'noto-serif': { label: '思源宋體', family: "'Noto Serif TC'", query: 'Noto+Serif+TC:wght@500;700;900' },
  wenkai: { label: '霞鶩文楷', family: "'LXGW WenKai TC'", query: 'LXGW+WenKai+TC:wght@400;700' },
  iansui: { label: '芫荽', family: "'Iansui'", query: 'Iansui' },
  goround: { label: '昭源圓體', family: "'Chiron GoRound TC'", query: 'Chiron+GoRound+TC:wght@400;700' },
  sung: { label: '昭源宋體', family: "'Chiron Sung HK'", query: 'Chiron+Sung+HK:wght@400;700' },
  huninn: { label: '粉圓', family: "'Huninn'", query: 'Huninn' }
} as const
export type FontKey = keyof typeof FONTS
export const FONT_KEYS = Object.keys(FONTS) as FontKey[]

/** 各 preset 的預設字體（標題、內文） */
export const PRESET_FONTS: Record<ThemePreset, [FontKey, FontKey]> = {
  exam: ['noto-serif', 'noto-sans'],
  letter: ['wenkai', 'wenkai'],
  minimal: ['noto-sans', 'noto-sans'],
  night: ['noto-serif', 'noto-sans']
}

export interface ThemeSpec {
  preset: ThemePreset
  /** auto：跟著裝置的淺色／深色；light、dark：固定 */
  scheme?: 'auto' | 'light' | 'dark'
  /** 重點色（按鈕、必填、題號、錯誤） */
  accent?: string
  /** 紙色（主要背景） */
  paper?: string
  /** 墨色（主要文字） */
  ink?: string
  displayFont?: FontKey
  bodyFont?: FontKey
  /** 封面圖：素材編號（上傳後拿到的 id） */
  cover?: string
  coverAlt?: string
  density?: 'comfortable' | 'compact'
  /** 自訂 CSS，作用範圍限定在表單內 */
  css?: string
}

export const DEFAULT_THEME: ThemeSpec = { preset: 'minimal' }

const HEX = /^#[0-9a-f]{6}$/i
export const ASSET_ID_RE = /^[A-Za-z0-9_-]{16,32}$/
export const MAX_CSS = 20_000

export interface Issue { path: string, message: string }

/* ───────── 對比度（WCAG） ───────── */
function luminance(hex: string) {
  const c = [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
}
export function contrast(a: string, b: string) {
  const x = luminance(a)
  const y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** 各 preset 淺色模式的紙色與墨色，用來檢查自訂顏色的對比 */
export const PRESET_COLORS: Record<ThemePreset, { paper: string, ink: string, accent: string, darkPaper: string, darkInk: string }> = {
  exam: { paper: '#f2e3a0', ink: '#2b2118', accent: '#c3321d', darkPaper: '#1b170e', darkInk: '#efe2b4' },
  letter: { paper: '#fbf7ee', ink: '#22324d', accent: '#c2405a', darkPaper: '#161a24', darkInk: '#e6e1d4' },
  minimal: { paper: '#ffffff', ink: '#16181d', accent: '#0f6e57', darkPaper: '#121417', darkInk: '#eceef1' },
  night: { paper: '#11141d', ink: '#efe8da', accent: '#ff8a3d', darkPaper: '#11141d', darkInk: '#efe8da' }
}

/* ───────── 自訂 CSS 的檢查 ───────── */

/**
 * 檢查並整理自訂 CSS。允許一般樣式規則、@media、@supports、@container、@keyframes；
 * 不允許 @import／@font-face 等外部資源、HTML、script 類寫法，url() 只能指向本站素材或內嵌圖片。
 * 大括號一定要成對，才能保證包上範圍選擇器之後不會「逃出」表單範圍。
 */
export function checkCss(input: string): { css: string, errors: string[] } {
  const errors: string[] = []
  let css = input.replace(/\r\n?/g, '\n')
  if (css.length > MAX_CSS) errors.push(`自訂 CSS 最多 ${MAX_CSS} 字元`)
  css = css.replace(/\/\*[\s\S]*?\*\//g, '')
  // 子選擇器 > 是合法的；< 只會出現在 HTML（像 </style>），一律不收
  if (css.includes('<')) errors.push('自訂 CSS 不能包含 < 或 HTML')
  if (/@(import|charset|namespace|font-face|page|property|layer)\b/i.test(css)) errors.push('自訂 CSS 不能用 @import、@font-face 等規則；字體請用主題的字體設定')
  if (/expression\s*\(|javascript:|behavior\s*:|-moz-binding|\\[0-9a-f]{1,6}/i.test(css)) errors.push('自訂 CSS 含有不允許的寫法')
  for (const m of css.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)) {
    const u = m[2]!
    if (!/^\/api\/assets\/[A-Za-z0-9_-]{16,32}$/.test(u) && !/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(u)) {
      errors.push(`url() 只能用本站素材（/api/assets/…）或內嵌圖片：${u.slice(0, 60)}`)
    }
  }
  let depth = 0
  let quote = ''
  for (let i = 0; i < css.length; i++) {
    const ch = css[i]!
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === '{') depth++
    else if (ch === '}' && --depth < 0) break
  }
  if (depth !== 0 || quote) errors.push('自訂 CSS 的大括號或引號沒有成對')
  return { css: css.trim(), errors }
}

/** 把自訂 CSS 包進範圍選擇器；@keyframes 不能巢狀，拉到外層 */
export function scopeCss(css: string, scope: string): string {
  const keyframes: string[] = []
  const rest: string[] = []
  let i = 0
  while (i < css.length) {
    const start = i
    let depth = 0
    let quote = ''
    for (; i < css.length; i++) {
      const ch = css[i]!
      if (quote) { if (ch === '\\') i++; else if (ch === quote) quote = ''; continue }
      if (ch === '"' || ch === "'") quote = ch
      else if (ch === '{') depth++
      else if (ch === '}') { depth--; if (depth === 0) { i++; break } }
      else if (ch === ';' && depth === 0) { i++; break }
    }
    const stmt = css.slice(start, i).trim()
    if (!stmt) continue
    if (/^@(-webkit-)?keyframes\b/i.test(stmt)) keyframes.push(stmt)
    else rest.push(stmt)
  }
  return [...keyframes, rest.length ? `${scope}{${rest.join('\n')}}` : ''].filter(Boolean).join('\n')
}

/* ───────── 驗證 ───────── */
export function validateTheme(input: unknown, path = 'theme'): { theme?: ThemeSpec, errors: Issue[], warnings: Issue[] } {
  const errors: Issue[] = []
  const warnings: Issue[] = []
  if (input === undefined || input === null) return { errors, warnings }
  if (typeof input !== 'object' || Array.isArray(input)) return { errors: [{ path, message: '主題要是一個物件' }], warnings }
  const t = input as Record<string, unknown>
  const preset = (t.preset ?? 'minimal') as ThemePreset
  if (!PRESET_KEYS.includes(preset)) errors.push({ path: `${path}.preset`, message: `沒有「${String(t.preset)}」這個主題；可用：${PRESET_KEYS.join('、')}` })
  const theme: ThemeSpec = { preset: PRESET_KEYS.includes(preset) ? preset : 'minimal' }

  if (t.scheme !== undefined) {
    if (t.scheme === 'auto' || t.scheme === 'light' || t.scheme === 'dark') { if (t.scheme !== 'auto') theme.scheme = t.scheme }
    else errors.push({ path: `${path}.scheme`, message: 'scheme 只能是 auto、light、dark' })
  }
  for (const key of ['accent', 'paper', 'ink'] as const) {
    const v = t[key]
    if (v === undefined || v === null || v === '') continue
    if (typeof v !== 'string' || !HEX.test(v)) errors.push({ path: `${path}.${key}`, message: '顏色要寫成 #rrggbb，例如 #c3321d' })
    else theme[key] = v.toLowerCase()
  }
  for (const key of ['displayFont', 'bodyFont'] as const) {
    const v = t[key]
    if (v === undefined || v === null || v === '') continue
    if (!FONT_KEYS.includes(v as FontKey)) errors.push({ path: `${path}.${key}`, message: `沒有這個字體；可用：${FONT_KEYS.join('、')}` })
    else theme[key] = v as FontKey
  }
  if (t.cover !== undefined && t.cover !== null && t.cover !== '') {
    if (typeof t.cover !== 'string' || !ASSET_ID_RE.test(t.cover)) errors.push({ path: `${path}.cover`, message: '封面要填上傳素材後拿到的 id' })
    else theme.cover = t.cover
  }
  if (typeof t.coverAlt === 'string' && t.coverAlt.trim()) theme.coverAlt = t.coverAlt.trim().slice(0, 200)
  if (t.density !== undefined) {
    if (t.density === 'compact') theme.density = 'compact'
    else if (t.density !== 'comfortable') errors.push({ path: `${path}.density`, message: 'density 只能是 comfortable 或 compact' })
  }
  if (typeof t.css === 'string' && t.css.trim()) {
    const checked = checkCss(t.css)
    checked.errors.forEach(message => errors.push({ path: `${path}.css`, message }))
    if (!checked.errors.length) theme.css = checked.css
  } else if (t.css !== undefined && t.css !== null && typeof t.css !== 'string') {
    errors.push({ path: `${path}.css`, message: 'css 要是字串' })
  }

  // 對比度：不擋，但提醒
  const base = PRESET_COLORS[theme.preset]
  const paper = theme.paper ?? (theme.scheme === 'dark' ? base.darkPaper : base.paper)
  const ink = theme.ink ?? (theme.scheme === 'dark' ? base.darkInk : base.ink)
  if (contrast(paper, ink) < 4.5) warnings.push({ path: `${path}.ink`, message: `文字與背景的對比只有 ${contrast(paper, ink).toFixed(1)}:1，建議至少 4.5:1，不然不好讀` })
  if (theme.accent && contrast(paper, theme.accent) < 3) warnings.push({ path: `${path}.accent`, message: `重點色與背景的對比只有 ${contrast(paper, theme.accent).toFixed(1)}:1，建議至少 3:1` })
  if ((theme.paper || theme.ink) && !theme.scheme) warnings.push({ path: `${path}.scheme`, message: '自訂了紙色或墨色但 scheme 是 auto：深色模式下會改用主題內建的深色配色。要固定配色請設 scheme: light 或 dark' })
  return { theme, errors, warnings }
}

/** 合併活動主題與表單主題：表單有寫的欄位優先 */
export function mergeTheme(eventTheme: ThemeSpec | undefined, formTheme: ThemeSpec | undefined): ThemeSpec {
  if (!formTheme) return eventTheme ?? DEFAULT_THEME
  if (!eventTheme || eventTheme.preset !== formTheme.preset) return formTheme
  return { ...eventTheme, ...formTheme, css: [eventTheme.css, formTheme.css].filter(Boolean).join('\n') || undefined }
}

/** 需要載入的 Google Fonts */
export function fontHref(theme: ThemeSpec): string {
  const [d, b] = PRESET_FONTS[theme.preset]
  const keys = new Set<FontKey>([theme.displayFont ?? d, theme.bodyFont ?? b])
  return `https://fonts.googleapis.com/css2?${[...keys].map(k => `family=${FONTS[k].query}`).join('&')}&display=swap`
}

/**
 * 把主題轉成 CSS：preset 的變數在 themes.css；這裡只輸出使用者調整的部分與自訂 CSS。
 * scope 是範圍選擇器，例如 .gq-theme[data-gq="f12"]。
 */
export function themeCss(theme: ThemeSpec, scope: string): string {
  const vars: string[] = []
  const [d, b] = PRESET_FONTS[theme.preset]
  if (theme.displayFont && theme.displayFont !== d) vars.push(`--serif:${FONTS[theme.displayFont].family},var(--fallback-serif);`)
  if (theme.bodyFont && theme.bodyFont !== b) vars.push(`--sans:${FONTS[theme.bodyFont].family},var(--fallback-sans);`)
  const colors: string[] = []
  if (theme.paper) {
    colors.push(`--paper:${theme.paper};`, `--paper-hi:color-mix(in srgb,${theme.paper} 70%,#fff);`, `--desk:color-mix(in srgb,${theme.paper} 86%,#000);`)
  }
  if (theme.ink) {
    const p = theme.paper ?? 'var(--paper)'
    colors.push(`--ink:${theme.ink};`, `--pencil:color-mix(in srgb,${theme.ink} 72%,${p});`, `--rule:color-mix(in srgb,${theme.ink} 38%,${p});`, `--rule-soft:color-mix(in srgb,${theme.ink} 18%,${p});`)
  }
  const accent = (a: string) => [`--red:${a};`, `--red-ink:color-mix(in srgb,${a} 82%,#000);`, `--red-wash:color-mix(in srgb,${a} 11%,transparent);`]
  const out: string[] = []
  if (vars.length) out.push(`${scope}{${vars.join('')}}`)
  if (theme.scheme) {
    const all = [...colors, ...(theme.accent ? accent(theme.accent) : [])]
    if (all.length) out.push(`${scope}{${all.join('')}}`)
  } else {
    const light = [...colors, ...(theme.accent ? accent(theme.accent) : [])]
    if (light.length) out.push(`@media (prefers-color-scheme: light){${scope}{${light.join('')}}}`)
    if (theme.accent) out.push(`@media (prefers-color-scheme: dark){${scope}{${accent(`color-mix(in srgb,${theme.accent} 62%,#fff)`).join('')}}}`)
  }
  if (theme.css) out.push(scopeCss(theme.css, scope))
  return out.join('\n')
}
