import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import type { ConversationPreview } from '../../../libs/common/archive'
import type { Action, Result, State } from '../../../libs/common/contract'
import type { VoiceTask } from '../../../libs/common/tasks'

const now = new Date().toISOString()
const running: VoiceTask = {
  id: randomUUID(),
  version: 3,
  kind: 'analysis',
  brief: 'Which work can start before the review?',
  status: 'running',
  createdAt: now,
  updatedAt: now,
  progress: 'Checked the latest project notes.',
}

async function activity(page: Page, tasks: VoiceTask[], calls: ConversationPreview[] = []) {
  const state: State = {
    project: 'Alder',
    mode: 'TEST',
    role: 'maya',
    names: { maya: 'Maya', sam: 'Sam' },
    notes: [],
    issues: [],
    standups: [],
    check: 'pending',
    scheduled: false,
    partnerScheduled: false,
    openai: false,
    realtime: false,
    tasks,
  }
  const actions: Action[] = []
  await page.route('**/api/**', (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/session') return route.fulfill({ json: { workspace: 'alder' } })
    const result: Result = { state }
    if (path === '/api/action') {
      const action: Action = request.postDataJSON()
      actions.push(action)
      if (action.type === 'cancelTask') {
        state.tasks = tasks.map((task) =>
          task.id === action.id
            ? { ...task, status: 'cancelled', version: task.version + 1 }
            : task,
        )
      } else if (action.type === 'forgetTask') {
        state.tasks = tasks.filter((task) => task.id !== action.id)
      } else if (action.type === 'history') {
        const cursor = calls.findIndex((item) => item.id === action.before)
        result.history = calls.slice(cursor + 1, cursor + 21)
      } else if (action.type === 'readConversation') {
        const match = calls.find((item) => item.id === action.id)!
        result.conversation = { ...match, summary: 'Keep mock tests separate from the release.' }
      } else if (action.type === 'deleteConversation') {
        calls = calls.filter((item) => item.id !== action.id)
      } else return route.abort()
    }
    state.history = calls.slice(0, 20)
    return route.fulfill({ json: result })
  })
  await page.goto('/#/workspace')
  await expect(page.getByRole('heading', { name: 'Hello, Maya.' })).toBeVisible()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog', { name: 'Your activity' })
  return { state, actions, dialog, button }
}

test('a task correction invalidates an open confirmation and the new version can be cancelled', async ({
  page,
}) => {
  const tasks = [{ ...running }]
  const { actions, button, dialog } = await activity(page, tasks)
  await button('Activity').click()
  const task = dialog.locator('summary')
  await task.press('Enter')
  await expect(dialog).toContainText('Checked the latest project notes.')
  await button('Cancel task').click()
  await expect(button('Keep task')).toBeVisible()
  tasks[0].version++
  tasks[0].brief = 'Review the revised brief instead.'
  await button('Refresh activity').click()
  await expect(task).toContainText('revised brief')
  await expect(button('Keep task')).toHaveCount(0)
  expect(actions).toHaveLength(0)
  await button('Cancel task').click()
  await button('Cancel task').click()
  await expect(task).toContainText('Cancelled')
  expect(actions).toEqual([
    expect.objectContaining({ type: 'cancelTask', id: running.id, version: 4 }),
  ])
  await button('Delete task').click()
  await button('Keep task').click()
  expect(actions).toHaveLength(1)
  await button('Delete task').click()
  await button('Delete task').click()
  await expect(dialog).not.toBeVisible()
  expect(actions[1]).toMatchObject({ type: 'forgetTask', id: running.id, version: 5 })
  await expect(button('Activity')).toHaveCount(0)
})

test('private web results show safe source links without stretching the phone or starting more work', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 580 })
  await page.emulateMedia({ colorScheme: 'dark' })
  const result: VoiceTask = {
    ...running,
    status: 'completed',
    kind: 'web',
    query: 'Release calendar',
    result: 'Sample text with an identifier ' + 'a'.repeat(128),
    sources: [
      { title: 'Release calendar', url: 'https://example.org/calendar' },
      { title: 'Unsupported protocol', url: 'javascript:alert(1)' },
      { title: 'User information', url: 'https://example.org@invalid.com/' },
    ],
  }
  const { actions, dialog, button } = await activity(page, [result])
  await expect(button('Activity')).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
  await button('Activity').click()
  await dialog.locator('summary').click()
  const link = dialog.getByRole('link')
  await expect(link).toHaveCount(1)
  await expect(link).toHaveAttribute('href', 'https://example.org/calendar')
  await expect(link).toHaveAttribute('rel', /noreferrer/)
  await expect(dialog).toContainText('example.org')
  await expect(dialog).toContainText('Private to Maya')
  await expect(button('Cancel task')).toHaveCount(0)
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(button('Activity')).toBeFocused()
  expect(actions).toEqual([])
})

test('call summaries load on demand, page by cursor and delete only after confirmation', async ({
  page,
}) => {
  const calls = Array.from({ length: 21 }, (_, index): ConversationPreview => ({
    id: randomUUID(),
    title: 'Review call ' + (index + 1),
    status: index === 0 ? 'failed' : 'ready',
    updatedAt: now,
  }))
  const { actions, dialog, button } = await activity(page, [], calls)
  await button('Activity').click()
  const call = (number: number) =>
    dialog.getByRole('button', { name: new RegExp('^Review call ' + number + ' ') })
  await call(1).click()
  await expect(dialog).toContainText('No recording is available')
  await expect(call(21)).toHaveCount(0)
  expect(actions).toEqual([])
  await call(1).click()
  await button('Load older calls').click()
  await expect(call(21)).toBeVisible()
  expect(actions[0]).toMatchObject({ type: 'history', before: calls[19].id })
  await expect(dialog).not.toContainText('Keep mock tests')
  await call(21).click()
  await expect(dialog).toContainText('Keep mock tests')
  expect(actions[1]).toMatchObject({ type: 'readConversation', id: calls[20].id })
  await button('Delete summary').click()
  await button('Keep').click()
  expect(actions).toHaveLength(2)
  await button('Delete summary').click()
  await button('Delete summary').click()
  await expect(call(21)).toHaveCount(0)
  expect(actions[2]).toMatchObject({ type: 'deleteConversation', id: calls[20].id })
  await expect(call(20)).toBeVisible()
})
