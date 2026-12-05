import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.E2E_PORT || 3123)
const baseURL = process.env.BASE_URL || `http://localhost:${port}`

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 900 } } },
    { name: 'mobile', use: { ...devices['Desktop Chrome'], viewport: { width: 400, height: 860 }, hasTouch: true }, testMatch: /submit\.spec/ }
  ],
  webServer: process.env.BASE_URL ? undefined : {
    // 每次測試用全新的資料庫
    command: `rm -rf .e2e-data && node .output/server/index.mjs`,
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      PORT: String(port),
      NUXT_DATABASE_PATH: '.e2e-data/test.sqlite',
      NUXT_ADMIN_USERNAME: 'tester',
      NUXT_ADMIN_PASSWORD: 'tester-password-123',
      NUXT_PUBLIC_APP_URL: baseURL
    }
  }
})
