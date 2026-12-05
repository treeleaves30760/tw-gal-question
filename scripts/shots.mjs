// 視覺檢查：在幾種寬度與明暗模式下截圖。用法：node scripts/shots.mjs [path] [outdir]
import { chromium } from '@playwright/test'
const base = process.env.BASE_URL || 'http://localhost:3000'
const path = process.argv[2] || '/'
const out = process.argv[3] || 'shots'
const browser = await chromium.launch()
for (const [w, h] of [[400, 860], [1440, 1000]]) {
  for (const scheme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, colorScheme: scheme, deviceScaleFactor: 1 })
    await page.goto(base + path, { waitUntil: 'networkidle' })
    await page.waitForTimeout(900)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    await page.screenshot({ path: `${out}/${path.replace(/\W+/g, '_') || 'root'}-${w}-${scheme}.png`, fullPage: true })
    console.log(w, scheme, 'horizontal overflow:', overflow)
    await page.close()
  }
}
await browser.close()
