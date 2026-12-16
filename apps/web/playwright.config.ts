import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  outputDir: '../../.agent-workspace/checks/web',
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:3180',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
    reducedMotion: 'reduce',
  },
})
