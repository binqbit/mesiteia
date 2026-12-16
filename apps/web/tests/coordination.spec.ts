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
