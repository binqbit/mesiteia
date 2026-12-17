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

test('A third teammate can be selected for a short agent exchange and a personal plan', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 780 })
  const state = fixture()
  state.names['member-1'] = 'Jo'
  let sent = 0
  await show(page, state, (action) => {
    if (action.type === 'switch') {
      expect(action.role).toBe('member-1')
      state.role = action.role
      return {}
    }
    expect(action).toMatchObject({
      type: 'colleague',
      request: { recipient: 'Jo', intent: 'ask', topic: 'availability' },
    })
    sent++
    state.exchanges = [
      {
        id: 'reply',
        from: 'maya',
        to: 'member-1',
        intent: 'ask',
        topic: 'availability',
        question: 'Are there any dates we should plan around?',
        answer: 'Unavailable on Monday.',
        validUntil: expires,
        createdAt: new Date(now).toISOString(),
      },
    ]
    return { exchangeId: 'reply' }
  })
  await button(page, 'Open standup').click()
  await button(page, 'Agent messages').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('combobox', { name: 'Send to' }).selectOption('member-1')
  await dialog.getByRole('combobox', { name: 'Topic' }).selectOption('availability')
  await expect(dialog).toContainText('Are there any dates we should plan around?')
  expect(sent).toBe(0)
  await button(page, 'Send to agent').click()
  await expect(dialog).toContainText('Unavailable on Monday.')
  expect(sent).toBe(1)
  await dialog.getByRole('combobox', { name: 'Message' }).selectOption('accepted')
  await expect(dialog).toContainText('I accepted the task.')
  await expect(dialog.getByRole('combobox', { name: 'Topic' })).toHaveValue('status')
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.clock.fastForward(21_000)
  await expect(dialog).not.toContainText('Unavailable on Monday.')
  await page.keyboard.press('Escape')
  await button(page, 'Switch teammate').click()
  await dialog.getByRole('button', { name: /^Jo/ }).click()
  await expect(dialog).toHaveCount(0)
  await button(page, 'Open navigation').click()
  await dialog.getByRole('button', { name: 'Assistant' }).click()
  await expect(page.getByRole('heading', { name: 'Hello, Jo.' })).toBeVisible()
})

test('Standup distinguishes suggested questions, the shared discussion and pending decisions', async ({
  page,
}) => {
  const state = fixture()
  state.preparation = { facts: ['Stable response format.'], questions: ['Can Sam use samples?'] }
  state.standups = [
    {
      id: 'meeting',
      status: 'ready',
      createdAt: new Date(now).toISOString(),
      validUntil: expires,
      recap: 'Try samples first.',
      discussion: [
        { role: 'maya', phase: 'update', text: 'Test payloads are ready.' },
        { role: 'sam', phase: 'clarify', text: 'Can I start now?' },
        { role: 'maya', phase: 'sync', text: 'Send the file this morning.' },
        { role: 'sam', phase: 'handoff', text: 'I will check with Sam.' },
      ],
      meeting: {
        reason: 'Confirmed sample access.',
        updates: [{ role: 'maya', facts: ['Samples available.'] }],
        coordination: ['Use a sample before release.'],
        openQuestions: [{ role: 'sam', question: 'When will the adapter be ready?' }],
      },
      plan: {
        id: 'f'.repeat(64),
        title: 'Check the sample',
        steps: ['Verify staging.'],
        decision: 'proposed',
      },
    },
  ]
  await show(page, state)
  await button(page, 'Open standup').click()
  await page.getByText('My talking points').click()
  await expect(page.getByText('Can Sam use samples?')).toBeVisible()
  await expect(page.locator('.plan')).toContainText('Confirmed sample access.')
  await expect(page.locator('.meeting')).toContainText('Try samples first.')
  await expect(page.getByText('Use a sample before release.')).toBeVisible()
  await expect(page.getByText(/When will the adapter be ready/)).toContainText('Sam')
  await page.getByText('Team updates').click()
  await expect(page.getByText('Samples available.')).toBeVisible()
  await page.getByText('Detailed report').click()
  for (const label of [
    'Team update',
    'Questions and answers',
    'Coordinating the work',
    'Follow-ups',
  ])
    await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible()
  await page.clock.fastForward(21_000)
  await expect(page.getByText('Use a sample before release.')).toHaveCount(0)
})

test('An agent answer in chat follows current permission even if its exchange id survives', async ({
  page,
}) => {
  const state = fixture()
  await show(page, state, () => {
    state.exchanges = [
      {
        id: 'entry',
        from: 'maya',
        to: 'sam',
        intent: 'ask',
        topic: 'adapter',
        question: 'Status?',
        answer: 'Samples work.',
        createdAt: new Date(now).toISOString(),
        validUntil: expires,
      },
    ]
    return { reply: 'Samples work.', exchangeId: 'entry' }
  })
  await page.getByLabel('Message your assistant').fill('Ask Sam about the adapter')
  await button(page, 'Send message').click()
  await expect(page.getByRole('log')).toContainText('Samples work.')
  state.exchanges![0].answer = 'No current update.'
  await button(page, 'Standup').click()
  await expect(button(page, 'Agent messages')).toBeVisible()
  await button(page, 'Assistant').click()
  await expect(page.getByRole('log')).toContainText('No current update.')
  await expect(page.getByRole('log')).not.toContainText('Samples work.')
  await page.clock.fastForward(21_000)
  await expect(page.getByRole('log')).toContainText('This agent reply is no longer available.')
})

test('general work uses the verified keys and explains a decision without API assumptions', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 380, height: 760 })
  const state = fixture()
  state.issues[0].summary = 'Approve a new logo'
  state.issues[1].summary = 'Publish the home page'
  state.preparation = {
    kind: 'general',
    facts: [],
    questions: ['What is the latest update on the linked work?'],
  }
  const recap = 'The first owner reports completion, but the next owner is still blocked.'
  await show(page, state, (action) => {
    expect(action.type).toBe('standup')
    state.standups = [
      {
        id: 'general',
        status: 'ready',
        createdAt: new Date(now).toISOString(),
        validUntil: expires,
        recap,
        discussion: [],
        meeting: {
          updates: [
            { role: 'maya', facts: ['The current task is complete.'] },
            { role: 'sam', facts: ['Work is blocked.'] },
          ],
          coordination: ['Compare the delivered result with what the next person is missing.'],
          openQuestions: [],
        },
        plan: {
          id: 'c'.repeat(64),
          title: 'Check the missing handoff',
          steps: ['Check whether ALD-42 still blocks ALD-51.'],
          decision: 'proposed',
        },
      },
    ]
    return {}
  })
  await button(page, 'Open standup').click()
  const intro = page.locator('.introduction')
  await expect(intro).toContainText('ALD-42 blocks ALD-51')
  await expect(intro).not.toContainText(/adapter|cursor|format/i)
  await button(page, 'Run standup').click()
  await expect(page.locator('.plan')).toContainText(recap)
  await expect(page.getByText(recap)).toHaveCount(1)
  expect(await page.locator('.scroll').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  )
  await page.screenshot({ path: info.outputPath('handoff.png') })
  await page.clock.fastForward(21_000)
  await expect(page.getByText(recap)).toHaveCount(0)
  await expect(button(page, 'Accept plan')).toHaveCount(0)
})

test('the owner can review, expire and remove cross-project context on a narrow screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const state = fixture()
  state.context!.personal = [
    { id: 'expire', detail: 'Unavailable on Wednesday.', until: expires },
    { id: 'durable', detail: 'I prefer short calls.' },
  ]
  const actions: Action[] = []
  await show(page, state, (action) => {
    actions.push(action)
    if (action.type === 'forgetPersonal') state.context!.personal = []
    return {}
  })
  await button(page, 'Open navigation').click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^My notes/ })
    .click()
  await button(page, 'Memory').click()
  const memory = page.getByRole('region', { name: 'Private memory' })
  await memory.getByText(/Across my projects · 2/).click()
  await expect(memory.getByText('Unavailable on Wednesday.')).toBeVisible()
  await page.clock.fastForward(21_000)
  await expect(memory.getByText('Unavailable on Wednesday.')).toHaveCount(0)
  await expect(memory.getByText('I prefer short calls.')).toBeVisible()
  await button(page, 'Remove personal memory 1').click()
  await expect(page.getByRole('dialog')).toContainText('original note stays')
  await button(page, 'Keep memory').click()
  expect(actions.filter((a) => a.type === 'forgetPersonal')).toHaveLength(0)
  await button(page, 'Remove personal memory 1').click()
  await button(page, 'Remove memory').click()
  await expect(memory.getByText('I prefer short calls.')).toHaveCount(0)
  expect(actions.filter((a) => a.type === 'forgetPersonal')).toMatchObject([{ id: 'durable' }])
  await expect(page.getByRole('dialog')).toHaveCount(0)
})
