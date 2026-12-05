import { fontHref, themeCss, type ThemeSpec } from '#shared/theme'

/** 載入主題需要的字體，並插入使用者調整過的顏色、字體與自訂 CSS（只作用在 data-gq=scope 範圍） */
export function useThemeHead(theme: () => ThemeSpec | undefined, scope: () => string) {
  useHead(() => {
    const t = theme()
    if (!t) return {}
    return {
      link: [{ rel: 'stylesheet', href: fontHref(t), key: 'gq-font' }],
      style: [{ key: 'gq-theme', innerHTML: themeCss(t, `.gq-theme[data-gq="${scope()}"]`) }]
    }
  })
}
