// 每一條都對應站上實際會載入的資源；新增外部相依時要同步更新，否則會被瀏覽器擋下。
const contentSecurityPolicy = [
  "default-src 'self'",
  // Nuxt SSR 的 hydration payload 是 inline script，目前沒有 nonce 機制，只能開 'unsafe-inline'
  "script-src 'self' 'unsafe-inline'",
  // Google Fonts 樣式表；Vue 的 style 綁定需要 'unsafe-inline'
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ')

const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=(), payment=(), usb=(), accelerometer=(), gyroscope=(), magnetometer=(), midi=(), display-capture=()',
  'Content-Security-Policy': contentSecurityPolicy
}

export default defineNuxtConfig({
  compatibilityDate: '2026-11-01',
  devtools: { enabled: false },
  css: ['~/assets/css/main.css'],
  app: {
    head: {
      htmlAttrs: { lang: 'zh-Hant-TW' },
      title: 'Gal同好會題目徵集',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'description', content: 'Galgame 評量卷（黃卷）題目徵集：不用登入，寫下題目、答案與註解就能投稿。' },
        { name: 'color-scheme', content: 'light dark' },
        { name: 'theme-color', content: '#f4e7a1', media: '(prefers-color-scheme: light)' },
        { name: 'theme-color', content: '#17130c', media: '(prefers-color-scheme: dark)' },
        { name: 'referrer', content: 'strict-origin-when-cross-origin' },
        { property: 'og:title', content: 'Gal同好會題目徵集' },
        { property: 'og:description', content: '來出一題吧：柚子社、枕社、Key 社、總複習，題目、答案、註解一次寫好。' },
        { property: 'og:type', content: 'website' }
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        {
          rel: 'stylesheet',
          href: 'https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;500;700&family=Noto+Serif+TC:wght@500;700;900&display=swap'
        }
      ]
    }
  },
  routeRules: {
    '/**': { headers: securityHeaders },
    '/admin/**': { ssr: false, headers: { ...securityHeaders, 'X-Robots-Tag': 'noindex, nofollow' } },
    '/api/**': { headers: { ...securityHeaders, 'Cache-Control': 'no-store' } }
  },
  runtimeConfig: {
    databasePath: './data/gal-question.sqlite',
    adminUsername: '',
    adminPassword: '',
    sessionDays: 14,
    sourceSalt: '',
    trustProxy: false,
    // 0＝完全忽略 X-Forwarded-For；N＝前面有 N 層可信代理，取 XFF 由右往左第 N 筆
    trustedProxyHops: 0,
    public: {
      appUrl: 'http://localhost:3000'
    }
  },
  nitro: {
    externals: { external: ['better-sqlite3'] }
  },
  vite: {
    optimizeDeps: { include: ['hyperformula', 'fflate'] }
  },
  typescript: { strict: true }
})
