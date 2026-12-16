import { expect, test, type Page } from '@playwright/test'
import type { State } from '../../../libs/common/contract'

// Never change a shared workspace to simulate an expiry or a permissions change.
async function openWorkspace(page: Page, patch: Partial<State> = {}) {
  const state: State = {
    role: 'maya',
    names: { maya: 'Maya', sam: 'Sam' },
    mode: 'TEST',
    project: 'Alder',
    notes: [],
    issues: [
      { kind: 'search', key: 'ALD-42', summary: 'Search API', status: 'In progress' },
      { kind: 'adapter', key: 'ALD-51', summary: 'Use search API', status: 'Blocked' },
    ],
    standups: [],
    check: 'pending',
    scheduled: false,
    partnerScheduled: false,
    openai: false,
    realtime: false,
    ...patch,
  }
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/session') return route.fulfill({ json: { workspace: 'alder' } })
    if (path === '/api/state') return route.fulfill({ json: { state } })
    return route.abort()
  })
  await page.goto('/#/workspace')
  await expect(page.getByRole('heading', { name: 'Hello, Maya.' })).toBeVisible()
  return state
}

test('An expiring review never turns into a new grant and deletion identifies its target', async ({
  page,
}) => {
  const now = Date.now()
  await page.clock.install({ time: now })
  const text = 'I am off Friday to go snowboarding.'
  const state = await openWorkspace(page, {
    notes: [
      {
        id: '1',
        source: 'voice',
        text,
        preview: ['Unavailable on Friday.'],
        updatedAt: new Date(now).toISOString(),
        sharedUntil: new Date(now + 15000).toISOString(),
      },
    ],
  })
  await page.getByRole('button', { name: /^My notes/ }).click()
  await page.getByRole('button', { name: 'Review sharing' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).not.toContainText('snowboarding')
  await expect(dialog.getByRole('button', { name: 'Withdraw sharing' })).toBeVisible()
  state.issues = []
  await page.clock.fastForward(15500)
  await expect(dialog).toContainText('Sharing changed or expired')
  await expect(dialog.getByRole('button', { name: 'Share with Sam' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Preview & share' }).click()
  await expect(dialog).toContainText('Restore access')
  await expect(dialog.getByRole('button', { name: 'Share with Sam' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(dialog).toContainText(text)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('article')).toContainText(text)
})

test('Daily preference and readiness remain distinct when partner and Jira access change', async ({
  page,
}) => {
  const state = await openWorkspace(page, { scheduled: true })
  const standup = page.getByRole('button', { name: 'Standup', exact: true })
  const daily = page.getByRole('switch', { name: 'Daily standup' })
  const refresh = async () => {
    await page.getByRole('button', { name: 'Assistant', exact: true }).click()
    await standup.click()
  }
  await standup.click()
  await expect(daily).toBeChecked()
  await expect(daily).toHaveAccessibleDescription(/Waiting for Sam/)
  state.partnerScheduled = true
  await refresh()
  await expect(daily).toHaveAccessibleDescription(/On for both of you/)
  state.issues = []
  await refresh()
  await expect(daily).toBeEnabled()
  await expect(daily).toHaveAccessibleDescription(/turn off your preference/)
  state.scheduled = false
  await refresh()
  await expect(daily).toBeDisabled()
  await expect(daily).toHaveAccessibleDescription(/Restore Jira access/)
})

test('Mobile Jira simulation identifies a passed check on the wrong build', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 660 })
  await openWorkspace(page, { check: 'wrong-build' })
  await page.getByRole('button', { name: 'Open navigation' }).click()
  await page.getByRole('button', { name: 'Jira work' }).click()
  const group = page.getByRole('group', { name: 'Simulated staging result' })
  await expect(group.getByRole('button', { pressed: true })).toHaveAccessibleName(
    'Build 183 passed',
  )
  await expect(page.getByRole('status')).toContainText('build 184 unverified')
  const targets = await group
    .getByRole('button')
    .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height))
  expect(targets).toHaveLength(3)
  expect(Math.min(...targets)).toBeGreaterThanOrEqual(44)
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Open standup' }).click()
  await expect(page.getByRole('button', { name: 'Alder · Wrong build (183)' })).toBeVisible()
})

test('the recipient, preview and send action fit together on short screens', async ({ page }) => {
  await openWorkspace(page)
  await page.getByRole('button', { name: 'Standup', exact: true }).click()
  await page.getByRole('button', { name: 'Agent messages' }).click()
  const dialog = page.getByRole('dialog')
  for (const [width, height] of [[320, 568], [800, 360]]) {
    await page.setViewportSize({ width, height })
    await expect(dialog.getByLabel('Send to')).toBeInViewport({ ratio: 1 })
    await expect(dialog.getByRole('blockquote')).toBeInViewport({ ratio: 1 })
    await expect(dialog.getByRole('button', { name: 'Send to agent' })).toBeInViewport({ ratio: 1 })
  }
})
