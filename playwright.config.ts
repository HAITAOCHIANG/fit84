import { defineConfig, devices } from '@playwright/test'

const { defaultBrowserType: _b, ...iphone } = devices['iPhone 13']
// 用 Chromium 模拟 iPhone 13 的尺寸与触摸；不等同于真机 Safari
export default defineConfig({
  testDir: 'tests/e2e', fullyParallel: true, retries: 0, timeout: 30000, reporter: 'list',
  expect: { timeout: 5000 },
  use: { ...iphone, browserName: 'chromium', baseURL: 'http://localhost:4174/', locale: 'zh-CN', timezoneId: 'Europe/London', actionTimeout: 5000 },
  webServer: { command: 'npx vite preview --port 4174 --strictPort', url: 'http://localhost:4174/', reuseExistingServer: !process.env.CI },
})
