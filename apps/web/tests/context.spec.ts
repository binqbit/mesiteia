import { expect, test, type Page } from '@playwright/test'
import type { Action, State } from '../../../libs/common/contract'
import type { PersonalContext, Period } from '../../../libs/common/context'

const now = Date.parse('2026-02-02T01:15:00Z')
const expires = new Date(now + 20_000).toISOString()

function period(start: string, end: string, summary: string): Period {
  return { start, end, summary, count: 1, closed: end < '2026-02-02' }
}

function context(): PersonalContext {
  return {
    timeZone: 'Europe/Kyiv',
    today: period('2026-02-02', '2026-02-02', 'Prepare an EPUB sample.'),
    yesterday: period('2026-02-01', '2026-02-01', 'Agreed to use the new reader.'),
    week: period('2026-02-02', '2026-02-08', 'Start reader tests.'),
    month: period('2026-02-01', '2026-02-28', 'Focus on reader integration.'),
    previousMonth: period('2026-01-01', '2026-01-31', 'Investigated alternatives.'),
    longTerm: ['Prefers voice updates.'],
    chat: [
      {
        id: 'memory',
        at: new Date(now).toISOString(),
        summary: 'Prepare an EPUB sample by Friday.',
      },
    ],
    briefing: ['Sam needs a sample to proceed.'],
    briefingUntil: expires,
  }
}

function fixture(): State {
  return {
    mode: 'TEST',
    timeZone: 'Europe/Kyiv',
    project: 'Alder',
    role: 'maya',
    names: { maya: 'Maya', sam: 'Sam' },
    issues: [
      { key: 'ALD-42', kind: 'search', summary: 'Reader', status: 'In progress' },
      { key: 'ALD-51', kind: 'adapter', summary: 'Adapter', status: 'Blocked' },
    ],
    notes: [],
    standups: [],
    check: 'pending',
    scheduled: false,
    partnerScheduled: false,
    openai: false,
    realtime: false,
    context: context(),
  }
}

async function show(page: Page, state: State, respond?: (action: Action) => object) {
  await page.clock.install({ time: now })
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/session') return route.fulfill({ json: { workspace: 'alder' } })
    if (path === '/api/state') return route.fulfill({ json: { state } })
    if (path === '/api/action' && respond) {
      const result = respond(route.request().postDataJSON())
      return route.fulfill({ json: { state, ...result } })
    }
    return route.abort()
  })
  await page.goto('/#/workspace')
  await expect(page.getByRole('heading', { name: 'Hello, Maya.' })).toBeVisible()
}

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true })

test('Memory keeps project dates, reveals earlier summaries and retires the briefing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 650 })
  const state = fixture()
  await show(page, state, (action) => {
    expect(action).toMatchObject({ type: 'context', day: '2026-01-29' })
    return {
      context: {
        ...context(),
        chat: [],
        today: period('2026-01-29', '2026-01-29', 'Compared two public tools.'),
      },
    }
  })
  await button(page, 'Open navigation').click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^My notes/ })
    .click()
  await button(page, 'Memory').click()
  const memory = page.getByRole('region', { name: 'Private memory' })
  await expect(memory).toContainText('Feb 2, 2026')
  await expect(memory).toContainText('Sam needs a sample')
  for (const [label, content] of [
    ['Yesterday', 'Agreed to use the new reader.'],
    ['This week', 'Start reader tests.'],
    ['This month', 'Focus on reader integration.'],
    ['Previous month', 'Investigated alternatives.'],
    ['Long-term memory', 'Prefers voice updates.'],
  ]) {
    await memory.getByText(label, { exact: true }).click()
    await expect(memory.getByText(content)).toBeVisible()
  }
  await page.clock.fastForward(21_000)
  await expect(memory).not.toContainText('Sam needs a sample')
  await page.getByLabel('Memory date').fill('2026-01-29')
  await button(page, 'View').click()
  await expect(memory).toContainText('Compared two public tools.')
  await expect(memory).not.toContainText('Sam needs a sample')
  expect(
    await page.locator('.scroll').evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true)
  await button(page, 'Today').click()
  await expect(memory).toContainText('Prepare an EPUB sample.')
})

test('Removing a chat memory clears previous turns and preserves an unsent draft', async ({
  page,
}) => {
  const state = fixture()
  await show(page, state, (action) => {
    if (action.type === 'message') return { reply: 'I will remember this.' }
    expect(action).toMatchObject({ type: 'forgetChat', id: 'memory' })
    state.context!.chat = []
    state.context!.today.summary = ''
    return {}
  })
  const input = page.getByLabel('Message your assistant')
  await input.fill('I need an EPUB sample.')
  await button(page, 'Send message').click()
  await expect(page.getByRole('log')).toContainText('I will remember this.')
  await input.fill('Unsent message')
  await button(page, /^My notes/).click()
  await button(page, 'Memory').click()
  await page.getByText(/Chat memory ·/).click()
  await button(page, /^Remove chat memory/).click()
  await expect(page.getByRole('dialog')).toContainText('Prepare an EPUB sample by Friday.')
  await button(page, 'Keep memory').click()
  await button(page, /^Remove chat memory/).click()
  await button(page, 'Remove memory').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Private memory' })).not.toContainText('EPUB')
  await button(page, 'Assistant').click()
  await expect(page.getByRole('log')).toHaveCount(0)
  await expect(input).toHaveValue('Unsent message')
})

test('First entry sets the calendar from the device once and keeps the saved time zone', async ({
  page,
}) => {
  const state = fixture()
  delete state.timeZone
  const timeZone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)
  let count = 0
  await show(page, state, (action) => {
    expect(action).toMatchObject({ type: 'timeZone', timeZone })
    count++
    state.timeZone = timeZone
    return {}
  })
  await button(page, /^My notes/).click()
  await expect(button(page, 'Memory')).toBeVisible()
  expect(count).toBe(1)
})
