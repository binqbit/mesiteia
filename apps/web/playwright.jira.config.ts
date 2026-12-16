import { defineConfig } from '@playwright/test'
import web from './playwright.config'

export default defineConfig({
  ...web,
  testDir: './jira-tests',
  outputDir: '../../.agent-workspace/checks/jira-ui',
  use: { ...web.use, baseURL: 'https://forge-ui.invalid', serviceWorkers: 'block' },
})
