import { randomUUID } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'
import type { Result } from '../../../libs/common/contract'

const headers = { 'X-Mesiteia': '1' }

async function resetTestSpace(page: Page) {
  const state = await page.request.get('/api/state', { headers })
  await expect(state).toBeOK()
  const result: Result = await state.json()
  expect(result.state).toMatchObject({ mode: 'TEST', openai: false, realtime: false })
  const reset = await page.request.post('/api/action', {
    headers,
    data: { type: 'reset', requestId: randomUUID() },
  })
  await expect(reset).toBeOK()
}

// Local sessions share one workspace. Only disposable TEST data may be reset.
test.beforeEach(async ({ page, baseURL }) => {
  const url = new URL(baseURL!)
  expect(['localhost', '127.0.0.1', '[::1]']).toContain(url.hostname)
  await resetTestSpace(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Hello, Maya.' })).toBeVisible()
})
test.afterEach(async ({ page, baseURL }) => {
  if (page.url().startsWith(baseURL!)) await resetTestSpace(page)
})

function button(page: Page, name: string | RegExp) {
  return page.getByRole('button', { name, exact: true })
}
async function checkWidth(page: Page) {
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
}

test('Chat saves a private note and the owner can share only its preview, revoke and delete it', async ({
  page,
}) => {
  const message = 'Remember I’m away Friday to go snowboarding.'
  await page.getByLabel('Message your assistant').fill(message)
  await button(page, 'Send message').click()
  await button(page, 'Saved to My notes').click()
  await page.getByRole('searchbox').fill('snowboarding')
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article')).toContainText('Private')
  await button(page, 'Preview & share').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Unavailable on Friday.')
  await expect(dialog).not.toContainText('snowboarding')
  await button(page, '1h').click()
  await button(page, 'Share with Sam').click()
  await page.getByRole('searchbox').clear()
  await button(page, 'Shared details').click()
  await page.getByRole('searchbox').fill('Friday')
  await expect(page.getByRole('article')).toContainText('Unavailable on Friday.')
  await expect(page.getByRole('article')).not.toContainText('snowboarding')
  await button(page, 'Review sharing').click()
  await button(page, 'Withdraw sharing').click()
  await expect(page.getByRole('article')).toHaveCount(0)
  await button(page, 'All notes').click()
  await button(page, 'Delete').click()
  await button(page, 'Delete note').click()
  await expect(page.getByRole('article')).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Hello, Maya.' })).toBeVisible()
  await expect(page.getByText('snowboarding', { exact: false })).toHaveCount(0)
})

test('A file excerpt can be trimmed or cancelled and stays out of saved notes', async ({
  page,
}) => {
  const picker = page.locator('input[type=file]')
  await picker.setInputFiles({
    name: 'bad.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from([0]),
  })
  await expect(page.getByRole('alert')).toContainText('UTF-8')
  await picker.setInputFiles({
    name: 'handoff.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('a'.repeat(8001)),
  })
  await expect(button(page, 'Use excerpt')).toBeDisabled()
  await button(page, 'Cancel').click()
  await expect(button(page, 'Remove file')).toHaveCount(0)
  await picker.setInputFiles({
    name: 'handoff.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('Build 299 passed. Private draft.'),
  })
  await page.getByLabel('File excerpt').fill('Build 299 passed.')
  await button(page, 'Use excerpt').click()
  await page.getByLabel('Message your assistant').fill('Which build passed?')
  await button(page, 'Send message').click()
  await expect(page.getByRole('log')).toContainText('Build 299 passed')
  await expect(page.getByRole('log')).not.toContainText('Private draft')
  await button(page, /^My notes/).click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article')).not.toContainText('299')
})

test('A shared edit changes Sam’s plan while the Jira issue stays blocked', async ({ page }) => {
  await button(page, 'Open standup').click()
  await button(page, 'Run standup').click()
  await expect(page.getByRole('heading', { name: 'Verify the search contract' })).toBeVisible({
    timeout: 15000,
  })
  await page.getByText('Detailed report').click()
  await expect(page.getByText('Sam’s agent').first()).toBeVisible()
  await button(page, 'Accept plan').click()
  await expect(page.getByText('accepted', { exact: true })).toBeVisible()
  await button(page, 'Switch to Sam').click()
  await expect(
    page.getByRole('heading', { name: 'Build the adapter with sample data' }),
  ).toBeVisible()
  await expect(button(page, 'Accept plan')).toBeVisible()
  await button(page, 'Decline').click()
  await expect(page.getByText('declined', { exact: true })).toBeVisible()
  await button(page, 'Switch to Maya').click()
  await button(page, /^My notes/).click()
  await button(page, 'Edit').click()
  await page
    .getByLabel('Note', { exact: true })
    .fill('The response format is stable, but the cursor will change.')
  await button(page, 'Save note').click()
  await button(page, 'Preview & share').click()
  await expect(page.getByRole('dialog')).toContainText('The pagination cursor will change.')
  await button(page, 'Share with Sam').click()
  await button(page, 'Standup').click()
  await expect(page.getByText('This plan needs a fresh check')).toBeVisible()
  await button(page, 'Switch to Sam').click()
  await expect(button(page, 'Switch to Maya')).toBeVisible()
  await button(page, 'Run standup').click()
  await expect(page.getByRole('heading', { name: 'Switch to the keyboard shortcut' })).toBeVisible({
    timeout: 15000,
  })
  await button(page, 'Jira work').click()
  await expect(page.getByText('Blocked')).toBeVisible()
})

test('Mobile navigation, schedule, simulated build verification and reset', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 })
  await checkWidth(page)
  const visit = async (name: string) => {
    await button(page, 'Open navigation').click()
    await page.getByRole('dialog').getByRole('button', { name, exact: true }).click()
  }
  await visit('Standup')
  const daily = page.getByRole('switch', { name: 'Daily standup' })
  await daily.click()
  await expect(daily).toBeChecked()
  await button(page, 'Switch to Sam').click()
  await expect(page.getByText(/Maya has opted in/)).toBeVisible()
  await visit('Jira work')
  await button(page, 'Build 183 passed').click()
  await expect(button(page, 'Build 183 passed')).toHaveAttribute('aria-pressed', 'true')
  await checkWidth(page)
  await visit('Standup')
  await button(page, 'Run standup').click()
  await expect(page.getByText(/183 does not verify build 184/)).toBeVisible({ timeout: 15000 })
  await visit('Jira work')
  await button(page, 'Build 184 passed').click()
  await expect(button(page, 'Build 184 passed')).toHaveAttribute('aria-pressed', 'true')
  await visit('Standup')
  await button(page, 'Run standup').click()
  await expect(page.getByRole('heading', { name: 'Review the live connection' })).toBeVisible({
    timeout: 15000,
  })
  await checkWidth(page)
  await button(page, 'Test').click()
  await button(page, 'Reset demo').click()
  await button(page, 'Reset demo').click()
  await expect(page.getByRole('heading', { name: 'Hello, Maya.' })).toBeVisible()
  await visit('Standup')
  await expect(daily).not.toBeChecked()
  await expect(page.getByText('Can the adapter start today?')).toBeVisible()
})

test('A dropped response after commit can be retried without saving a duplicate note', async ({
  page,
}) => {
  await page.route(
    '**/api/action',
    async (route) => {
      const committed = await route.fetch()
      await expect(committed).toBeOK()
      await route.abort()
    },
    { times: 1 },
  )
  const message = page.getByLabel('Message your assistant')
  await message.fill('Remember the team prefers a short email.')
  await button(page, 'Send message').click()
  await expect(page.getByRole('alert')).toContainText('Connection interrupted')
  await expect(message).toHaveValue('Remember the team prefers a short email.')
  await button(page, 'Send message').click()
  await button(page, /^My notes/).click()
  await page.getByRole('searchbox').fill('short email')
  await expect(page.getByRole('article')).toHaveCount(1)
})

test('Offline access check protects an unsaved draft and restores it after reconnection', async ({
  page,
  context,
}) => {
  await button(page, /^My notes/).click()
  await button(page, 'New note').click()
  const note = page.getByLabel('Note', { exact: true })
  await note.fill('Private draft')
  try {
    await context.setOffline(true)
    await expect(page.getByRole('status')).toContainText('offline')
  } finally {
    await context.setOffline(false)
  }
  await expect(page.getByText('You’re offline.', { exact: false })).toHaveCount(0)
  await expect(note).toHaveValue('Private draft')
  await button(page, 'Cancel').click()
  await expect(page.getByText('Private draft')).toHaveCount(0)
})

test('The browser hides a plan after simulated expiry and leaves the notebook usable on Jira denial', async ({
  page,
}) => {
  await button(page, 'Open standup').click()
  await button(page, 'Run standup').click()
  const plan = page.getByRole('heading', { name: 'Verify the search contract' })
  await expect(plan).toBeVisible({ timeout: 15000 })
  await button(page, 'Assistant').click()
  const now = Date.now()
  await page.clock.install({ time: now })
  const expires = new Date(now + 15000).toISOString()
  let allowed = true
  await page.route('**/api/state', async (route) => {
    const response = await route.fetch()
    const result: Result = await response.json()
    for (const run of result.state.standups) {
      if (run.status === 'ready') run.validUntil = expires
    }
    if (!allowed) result.state.issues = []
    await route.fulfill({ response, json: result })
  })
  await button(page, 'Standup').click()
  await expect(plan).toBeVisible()
  await page.clock.fastForward(15500)
  await expect(page.getByText('This plan needs a fresh check')).toBeVisible()
  await expect(button(page, 'Accept plan')).toHaveCount(0)
  allowed = false
  await button(page, 'Assistant').click()
  await button(page, 'Open standup').click()
  await expect(page.getByText(/linked work is unavailable/)).toBeVisible()
  await expect(button(page, 'Run standup')).toBeDisabled()
  await button(page, /^My notes/).click()
  await button(page, 'Review sharing').click()
  await expect(button(page, 'Withdraw sharing')).toBeEnabled()
})
