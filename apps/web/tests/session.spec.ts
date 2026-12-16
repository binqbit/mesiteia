import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import type { Result } from '../../../libs/common/contract'

const headers = { 'X-Mesiteia': '1' }
const picker = (page: Page) => page.getByRole('combobox', { name: 'Demo workspace' })
const switcher = (page: Page, name: string) =>
  page.getByRole('button', { name: 'Switch workspace, ' + name, exact: true })

test.beforeEach(async ({ page, baseURL }) => {
  expect(['localhost', '127.0.0.1', '[::1]']).toContain(new URL(baseURL!).hostname)
  await page.goto('/#/workspace')
  await expect(picker(page)).toHaveValue('alder')
  await expect(page).toHaveURL('/')
})

async function enterBirch(page: Page, entry: 'Log in' | 'Try the demo') {
  await picker(page).selectOption({ label: 'Birch' })
  const pending = page.waitForResponse('**/api/state')
  await page.getByRole('button', { name: entry, exact: true }).click()
  const result: Result = await (await pending).json()
  expect(result.state).toMatchObject({
    mode: 'TEST',
    project: 'Birch',
    role: 'maya',
    openai: false,
    realtime: false,
  })
  await expect(page).toHaveURL('/#/workspace')
  await expect(switcher(page, 'Birch')).toBeVisible()
}

async function switchProject(page: Page, from: string, to: string) {
  await switcher(page, from).click()
  const dialog = page.getByRole('dialog', { name: 'Switch workspace' })
  await expect(dialog.getByRole('button', { name: new RegExp('^' + from) })).toBeDisabled()
  await dialog.getByRole('button', { name: new RegExp('^' + to) }).click()
  await expect(switcher(page, to)).toBeVisible()
}

test('Log in restores the chosen project and person until explicit logout', async ({ page }) => {
  await enterBirch(page, 'Log in')
  await page.getByRole('button', { name: 'Maya Birch' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /^Sam/ }).click()
  await expect(page.getByRole('heading', { name: 'Hello, Sam.' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Hello, Sam.' })).toBeVisible()
  await page.getByRole('button', { name: 'Jira work' }).click()
  await expect(page.getByText('BIR-42', { exact: true })).toBeVisible()
  await switchProject(page, 'Birch', 'Alder')
  await expect(page.getByRole('heading', { name: 'Hello, Sam.' })).toBeVisible()
  await page.getByRole('button', { name: 'Jira work' }).click()
  await expect(page.getByText('ALD-42', { exact: true })).toBeVisible()
  await expect(page.getByText('BIR-42', { exact: true })).toHaveCount(0)

  await switcher(page, 'Alder').click()
  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(picker(page)).toBeVisible()
  expect(await (await page.request.get('/api/session', { headers })).json()).toEqual({
    workspace: null,
  })
  await page.reload()
  await expect(picker(page)).toBeVisible()
  await page.goto('/#/workspace')
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('navigation', { name: 'Workspace' })).toHaveCount(0)
})

test('Try the demo keeps a Birch note out of Alder and brings it back after switching', async ({
  page,
}) => {
  await enterBirch(page, 'Try the demo')
  const marker = 'Birch handoff ' + randomUUID()
  const notes = page.getByRole('button', { name: /^My notes/ })
  await notes.click()
  await page.getByRole('button', { name: 'New note' }).click()
  await page.getByRole('textbox', { name: 'Note', exact: true }).fill(marker)
  const pending = page.waitForResponse('**/api/action')
  await page.getByRole('button', { name: 'Save note' }).click()
  const saved: Result = await (await pending).json()
  expect(saved.noteId).toBeTruthy()
  try {
    await expect(page.getByText(marker, { exact: true })).toBeVisible()
    await switchProject(page, 'Birch', 'Alder')
    await notes.click()
    await expect(page.getByRole('heading', { name: 'My notes' })).toBeVisible()
    await expect(page.getByText(marker, { exact: true })).toHaveCount(0)
    await switchProject(page, 'Alder', 'Birch')
    await notes.click()
    await expect(page.getByText(marker, { exact: true })).toBeVisible()
  } finally {
    // Delete only this test's note. Other browser tests can be using Alder.
    await expect(
      await page.request.post('/api/session', { headers, data: { workspace: 'birch' } }),
    ).toBeOK()
    await expect(
      await page.request.post('/api/action', {
        headers: { ...headers, 'X-Mesiteia-Workspace': 'birch', 'X-Mesiteia-Role': 'maya' },
        data: { type: 'forget', id: saved.noteId, requestId: randomUUID() },
      }),
    ).toBeOK()
    await page.request.delete('/api/session', { headers })
  }
})

test('A workspace switch in another tab prevents a stale Birch draft from reaching Alder', async ({
  page,
}) => {
  await enterBirch(page, 'Try the demo')
  const draft = page.getByLabel('Message your assistant')
  await draft.fill('Unsaved Birch handoff')
  // Another tab shares the same cookie. Trigger a read, never a write, on the stale page.
  await expect(
    await page.request.post('/api/session', { headers, data: { workspace: 'alder' } }),
  ).toBeOK()
  const refresh = page.waitForResponse('**/api/state')
  await page.getByRole('button', { name: 'Jira work' }).click()
  expect((await refresh).status()).toBe(401)
  await expect(picker(page)).toBeVisible()
  await expect(draft).toHaveCount(0)
  await page.goto('/#/workspace')
  await expect(switcher(page, 'Alder')).toBeVisible()
  await expect(draft).toHaveValue('')
  await page.request.delete('/api/session', { headers })
})

test('The privacy policy is visible before entry and accessible in the assistant', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 660 })
  const policy = page.getByRole('button', { name: /^privacy policy$/i })
  await expect(policy).toBeInViewport()
  await policy.click()
  const dialog = page.getByRole('dialog', { name: 'Privacy policy' })
  await expect(dialog).toContainText('OpenAI')
  await expect(dialog).toContainText('Use fictional details')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Log in' }).click()
  await page.getByRole('button', { name: /Rule-based chat/ }).click()
  await policy.click()
  await expect(dialog).toContainText('Review or delete it in My notes')
})

test('An old tab refresh cannot sign the user out of the next workspace', async ({ page }) => {
  await enterBirch(page, 'Log in')
  let release!: () => void
  const paused = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/state', async (route) => {
    if (route.request().headers()['x-mesiteia-workspace'] !== 'birch') return route.continue()
    await paused
    await route.fulfill({ status: 401, json: { message: 'The previous session ended.' } })
  })
  const refresh = page.waitForRequest('**/api/state')
  await page.getByRole('button', { name: 'Jira work' }).click()
  await refresh
  try {
    await switchProject(page, 'Birch', 'Alder')
  } finally {
    release()
  }
  await page.getByRole('button', { name: 'Jira work' }).click()
  await expect(page.getByText('ALD-42', { exact: true })).toBeVisible()
  await expect(switcher(page, 'Alder')).toBeVisible()
})
