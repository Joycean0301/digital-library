import { defineConfig } from '@playwright/test'

/**
 * Screenshot capture for the user guide (not a test suite).
 * Run through scripts/guide/run.sh, which starts the demo server.
 */
export default defineConfig({
  testDir: '.',
  testMatch: process.env.GUIDE_SPEC ?? 'capture.guide.ts',
  timeout: 15 * 60 * 1000,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: process.env.GUIDE_BASE_URL ?? 'http://localhost:8100',
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    colorScheme: 'light',
    actionTimeout: 6000,
  },
})
