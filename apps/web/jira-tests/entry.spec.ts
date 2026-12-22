import { test, expect, type Page, type Route } from '@playwright/test'
import { mockPeer } from '../tests/peer'
import { resolve } from 'node:path'
import type { State } from '../../../libs/common/contract'
import type { JiraPair, JiraPicker, JiraSelection } from '../../../libs/common/jira-picker'

const search = { key: 'APP-1', summary: 'Search API', status: 'In Progress' }
const adapter = { key: 'APP-2', summary: 'Search adapter', status: 'In Progress' }
const backup = {
  key: 'APP-3',
  summary: 'Keyboard shortcuts',
  status: 'Open',
  backupEligible: true as const,
}
const unknown = { key: 'APP-4', summary: 'Unknown dependencies', status: 'Open' }
const other = {
  key: 'DOC-4',
  summary: 'Draft article',
  status: 'Open',
  backupEligible: true as const,
}
const pair: JiraPair = { search, adapter, role: 'sam', ticket: 'opaque-integrator-ticket' }
const choices: JiraPicker = {
  mode: 'select',
  issues: [adapter, backup, unknown, other],
  pairs: [pair],
  more: false,
}
const state: State = {
  mode: 'LIVE',
  role: 'sam',
  names: { sam: 'Dana', maya: 'Alex' },
  project: 'APP',
  issues: [
    { ...search, kind: 'search' },
    { ...adapter, kind: 'adapter' },
  ],
  notes: [],
  standups: [],
  check: 'pending',
  scheduled: false,
  partnerScheduled: false,
  openai: false,
  realtime: false,
}

type Command = {
  method: string
  path: string
  body?: { type?: string; text?: string; requestId?: string }
  selection?: JiraSelection
}

function staticBuild(route: Route, prefix: string, unexpected: string[]) {
  const root = resolve(process.env.FORGE_UI_DIRECTORY ?? '../forge/dist')
  const { origin, pathname } = new URL(route.request().url())
  const file = pathname.slice(prefix.length) || 'index.html'
  if (
    origin !== 'https://forge-ui.invalid' ||
    !pathname.startsWith(prefix) ||
    !/^(?:assets\/)?[a-zA-Z0-9_.-]+\.(?:js|css|html|woff2|svg)$/.test(file)
  ) {
    unexpected.push(pathname)
    return route.abort()
  }
  return route.fulfill({
    path: resolve(root, file),
    headers: {
      'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'",
    },
  })
}

// Load the actual Forge build and @forge/bridge. Replace only the host and
// remote responses. No requests can reach Jira, a local API or a paid service.
async function installHost(
  page: Page,
  discover: (assigned: boolean) => unknown,
  reply: (command: Command) => unknown = () => ({ state }),
  navigate?: (location: unknown) => void,
) {
  const commands: Command[] = []
  const unexpected: string[] = []
  page.on('pageerror', (error) => unexpected.push(error.message))
  await page.route('**/*', (route) => staticBuild(route, '/', unexpected))
  await page.exposeFunction(
    'fixtureBridge',
    (method: string, data: { functionKey: string; payload: Command }) => {
      if (method === 'navigate' && navigate) return navigate(data)
      const { functionKey, payload } = data
      if (method === 'invoke' && functionKey === 'jiraWork') {
        if (Object.keys(payload).length === 0) return discover(false)
        if (Object.keys(payload).length === 1 && 'scope' in payload && payload.scope === 'assigned')
          return discover(true)
      }
      if (method === 'invoke' && functionKey === 'api') {
        commands.push(payload)
        return reply(payload)
      }
      unexpected.push(method + ' ' + functionKey)
      throw Error('Unexpected bridge command')
    },
  )
  await page.addInitScript(() => {
    Object.assign(window, { __bridge: { callBridge: Reflect.get(window, 'fixtureBridge') } })
  })
  return { commands, unexpected }
}

async function frame(...options: Parameters<typeof installHost>) {
  const host = await installHost(...options)
  await options[0].goto('/')
  return host
}

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

test('only the chosen ticket and optional same-project task reach the workspace', async ({
  page,
}, info) => {
  const { commands, unexpected } = await frame(
    page,
    () => choices,
    () => ({ state, reply: 'I saved a note.' }),
  )
  const card = page.getByRole('article', { name: 'APP-1 blocks APP-2' })
  await expect(card.getByText('Your task').locator('..')).toContainText('APP-2')
  await expect(card).toContainText('Search API')
  await expect(card.getByText('In Progress')).toHaveCount(2)
  await expect(page.getByText(/Open tasks assigned to you/)).toBeVisible()
  const select = page.getByLabel('Backup task (optional)')
  await expect(select).toHaveValue('')
  await expect(select.locator('option')).toHaveCount(2)
  await expect(select.locator('option').last()).toContainText(backup.key)
  await expect(select.locator('option', { hasText: unknown.key })).toHaveCount(0)
  await select.selectOption(backup.key)
  expect(commands).toEqual([])
  await page.screenshot({ path: info.outputPath('jira-picker.png'), fullPage: true })
  await button(page, 'Open assistant').click()
  await expect(page.getByRole('heading', { name: 'Hello, Dana.' })).toBeVisible()
  await expect(page.getByText('Demo mode')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Switch to/ })).toHaveCount(0)
  await page
    .getByLabel('Message your assistant')
    .fill('Remember the adapter can use sample responses.')
  await button(page, 'Send message').click()
  await expect(page.getByRole('log')).toContainText('I saved a note.')
  await button(page, 'Jira work').click()
  await expect(page.getByText('blocks')).toBeVisible()
  await expect(page.getByText('Search API')).toBeVisible()
  await expect(page.getByRole('group', { name: 'Simulated staging result' })).toHaveCount(0)
  expect(commands[0]).toEqual({
    method: 'GET',
    path: '/api/state',
    selection: { ticket: pair.ticket, shortcut: backup.key },
  })
  expect(commands[1]).toMatchObject({
    method: 'POST',
    path: '/api/action',
    body: { type: 'message', requestId: expect.any(String) },
  })
  expect(
    commands.every(
      (c) => c.selection?.ticket === pair.ticket && c.selection.shortcut === backup.key,
    ),
  ).toBe(true)
  expect(
    await page.evaluate(() => JSON.stringify([sessionStorage, localStorage, location.href])),
  ).not.toContain(pair.ticket)
  await button(page, 'Change Jira work').click()
  await button(page, 'Choose another handoff').click()
  await expect(select).toHaveValue('')
  await button(page, 'Open assistant').click()
  await expect(page.getByRole('heading', { name: 'Hello, Dana.' })).toBeVisible()
  expect(commands.at(-1)?.selection).toEqual({ ticket: pair.ticket })
  await expect(page.getByRole('log')).toHaveCount(0)
  await page.reload()
  await expect(card).toBeVisible()
  expect(unexpected).toEqual([])
})

test('keyless chat opens without setup and can withdraw a specific automatic update in place', async ({
  page,
}, info) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 375, height: 667 })
  const note = {
    id: 'note-1',
    text: 'I am blocked. Private reason goes here.',
    preview: ['Work is blocked.'],
    sharedUntil: new Date(Date.now() + 3600000).toISOString(),
    updatedAt: new Date().toISOString(),
    automatic: true,
    source: 'chat',
  }
  const { commands, unexpected } = await frame(
    page,
    () => ({ mode: 'direct', ticket: pair.ticket }),
    (command) => {
      if (command.body?.type === 'message')
        return { state: { ...state, notes: [note] }, noteId: note.id, reply: 'I saved a note.' }
      if (command.body?.type === 'withdraw')
        return { state: { ...state, notes: [{ ...note, sharedUntil: undefined }] } }
      return { state }
    },
  )
  const write = button(page, 'Write an update')
  await expect(write).toHaveAccessibleDescription(/team may see work updates for 48 hours/)
  await expect(button(page, 'Voice setup')).toBeInViewport()
  await page.screenshot({ path: info.outputPath('chat-ready.png') })
  await write.click()
  const composer = page.getByLabel('Message your assistant')
  await expect(composer).toBeFocused()
  expect(commands).toHaveLength(1)
  await composer.fill(note.text)
  await button(page, 'Send message').click()
  const shared = page.locator('.shared-wording')
  await expect(shared).toContainText('Work is blocked.')
  await expect(shared).not.toContainText('Private reason')
  await expect(shared).toContainText('Until')
  await expect(button(page, 'Withdraw sharing')).toBeInViewport()
  await page.screenshot({ path: info.outputPath('automatic-update.png') })
  await button(page, 'Withdraw sharing').click()
  await expect(shared).toHaveCount(0)
  await expect(button(page, 'Saved to My notes')).toBeVisible()
  expect(commands.at(-1)).toMatchObject({
    selection: { ticket: pair.ticket },
    body: { type: 'withdraw', id: note.id, requestId: expect.any(String) },
  })
  expect(unexpected).toEqual([])
})

test('a narrow dark picker keeps solo roles separate for the signed-in assignee', async ({
  page,
}, info) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 320, height: 640 })
  const { commands, unexpected } = await frame(
    page,
    () => ({
      ...choices,
      issues: [adapter, search, backup],
      pairs: [
        { ...pair, role: 'maya', ticket: 'own-api', solo: true },
        { ...pair, ticket: 'own-adapter', solo: true },
      ],
    }),
    (c) => ({ state: { ...state, role: c.selection?.ticket === 'own-api' ? 'maya' : 'sam' } }),
  )
  const cards = page.getByRole('article')
  await expect(cards).toHaveCount(2)
  await expect(cards.first()).toContainText('Solo rehearsal · APP-1')
  await expect(cards.last()).toContainText('Solo rehearsal · APP-2')
  await expect(cards.first().getByRole('combobox')).toHaveCount(0)
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('jira-solo-mobile.png'), fullPage: true })
  await cards.first().getByRole('button', { name: 'Open assistant' }).click()
  await expect(page.getByText('Jira Cloud · Solo rehearsal · APP-1')).toBeVisible()
  await button(page, 'Open navigation').click()
  await button(page, 'Change Jira work').click()
  await button(page, 'Choose another handoff').click()
  await cards.last().getByRole('button', { name: 'Open assistant' }).click()
  await expect(page.getByText('Jira Cloud · Solo rehearsal · APP-2')).toBeVisible()
  expect(commands.map((c) => c.selection)).toEqual([
    { ticket: 'own-api' },
    { ticket: 'own-adapter' },
  ])
  expect(unexpected).toEqual([])
})

test('a solo switch clears the previous draft and reopens only the signed opposite side of this link', async ({
  page,
}, info) => {
  const release = {
    ...pair,
    search: { ...search, summary: 'Review migration' },
    adapter: { ...adapter, summary: 'Release service' },
  }
  const { commands, unexpected } = await frame(
    page,
    () => ({
      ...choices,
      issues: [release.search, release.adapter, backup],
      pairs: [
        { ...release, role: 'maya', ticket: 'first', solo: true },
        {
          ...release,
          search: { ...release.search, key: 'APP-5' },
          ticket: 'unrelated',
          solo: true,
        },
        { ...release, ticket: 'second', solo: true },
      ],
    }),
    (c) => ({
      state: {
        ...state,
        issues: [
          { ...release.search, kind: 'search' },
          { ...release.adapter, kind: 'adapter' },
        ],
        role: c.selection?.ticket === 'first' ? 'maya' : 'sam',
      },
    }),
  )
  await expect(page.getByRole('article')).toHaveCount(3)
  await expect(page.getByRole('main')).not.toContainText(/API|adapter|cursor/i)
  await page.getByRole('article').first().getByRole('button', { name: 'Open assistant' }).click()
  const composer = page.getByLabel('Message your assistant')
  await composer.fill('private unsent draft')
  await button(page, 'Change Jira work').click()
  await expect(page.getByRole('dialog')).toContainText('unsent draft')
  await page.screenshot({ path: info.outputPath('solo-switch.png') })
  await button(page, 'Open APP-2 assistant').click()
  await expect(page.getByText('Jira Cloud · Solo rehearsal · APP-2')).toBeVisible()
  await expect(composer).toHaveValue('')
  await button(page, 'Change Jira work').click()
  await button(page, 'Open APP-1 assistant').click()
  await expect(page.getByText('Jira Cloud · Solo rehearsal · APP-1')).toBeVisible()
  await button(page, 'Standup').click()
  await button(page, 'Agent messages').click()
  const topics = page.getByRole('combobox', { name: 'Topic' })
  await expect(topics.getByRole('option')).toHaveText(['Task status', 'Availability', 'Blockers'])
  await page.getByRole('combobox', { name: 'Message' }).selectOption('accepted')
  await expect(topics.getByRole('option')).toHaveText(['Task status'])
  expect(commands.map((c) => c.selection)).toEqual([
    { ticket: 'first' },
    { ticket: 'second' },
    { ticket: 'first' },
    { ticket: 'first' }, // Fresh read on opening Standup
  ])
  expect(unexpected).toEqual([])
})

test('discovery fails closed, recovers and explains missing Jira work before contacting the API', async ({
  page,
}) => {
  const outcomes = [
    { mode: 'unavailable' },
    { mode: 'select', issues: [], pairs: [{ ticket: 'invalid' }], more: false },
    { mode: 'select', issues: [], pairs: [], more: false },
    { ...choices, pairs: [], more: true },
    choices,
  ]
  const { commands, unexpected } = await frame(page, () => outcomes.shift())
  await expect(page.getByRole('alert')).toContainText('permissions')
  await button(page, 'Try again').click()
  await expect.poll(() => outcomes.length).toBe(3)
  await expect(page.getByRole('alert')).toContainText('permissions')
  await button(page, 'Try again').click()
  await expect(page.getByRole('heading', { name: 'No open tasks found' })).toBeVisible()
  await button(page, 'Refresh').click()
  await expect(page.getByRole('heading', { name: 'No matching handoff yet' })).toBeVisible()
  await expect(page.getByText(/20 most recently/)).toBeVisible()
  await expect(page.getByText(adapter.summary)).toBeVisible()
  await expect(button(page, 'Open assistant')).toHaveCount(0)
  await button(page, 'Refresh').click()
  await expect(button(page, 'Open assistant')).toBeVisible()
  expect(commands).toEqual([])
  expect(unexpected).toEqual([])
})

test('backend failure and a demo response never expose a demo workspace or bridge diagnostics', async ({
  page,
}) => {
  let attempt = 0
  const { unexpected } = await frame(
    page,
    () => choices,
    () => {
      if (++attempt === 1) throw Error('Private resolver details')
      if (attempt === 2) return { state: { ...state, mode: 'DEMO' } }
      return { state }
    },
  )
  await button(page, 'Open assistant').click()
  await expect(page.getByRole('status')).toContainText('Check Jira permissions')
  await expect(page.getByText('Private resolver details')).toHaveCount(0)
  await button(page, 'Try again').click()
  await expect.poll(() => attempt).toBe(2)
  await expect(page.getByText('Demo mode')).toHaveCount(0)
  await button(page, 'Change Jira work').click()
  await button(page, 'Open assistant').click()
  await expect(page.getByRole('heading', { name: 'Hello, Dana.' })).toBeVisible()
  expect(unexpected).toEqual([])
})

test('fixed bindings remain usable and a rejected microphone never opens a paid session', async ({
  page,
}) => {
  await mockPeer(page, 'NotAllowedError')
  const { commands, unexpected } = await frame(
    page,
    () => ({ mode: 'fixed' }),
    () => ({ state: { ...state, realtime: true } }),
  )
  await expect(button(page, 'Change Jira work')).toHaveCount(0)
  await button(page, 'Start a call').click()
  await expect(page.getByText(/Allow microphone access/)).toBeVisible()
  await button(page, 'Use chat').click()
  await expect(page.getByLabel('Message your assistant')).toBeFocused()
  expect(commands).toEqual([{ method: 'GET', path: '/api/state' }])
  expect(unexpected).toEqual([])
})

test('a lost Jira permission removes linked details and prevents a standup', async ({ page }) => {
  let permitted = true
  const { unexpected } = await frame(
    page,
    () => choices,
    () => ({
      state: permitted
        ? state
        : {
            ...state,
            issues: [],
            notice: 'Jira access is unavailable.',
          },
    }),
  )
  await button(page, 'Open assistant').click()
  await button(page, 'Jira work').click()
  await expect(page.getByText('Search API')).toBeVisible()
  permitted = false
  await button(page, 'Refresh').click()
  await expect(page.getByText(/Work unavailable/)).toBeVisible()
  await expect(page.getByText('Search API')).toHaveCount(0)
  await button(page, 'Standup').click()
  await expect(button(page, 'Run standup')).toBeDisabled()
  await expect(button(page, 'Agent messages')).toHaveCount(0)
  expect(unexpected).toEqual([])
})

test('a revoked handoff hides the previous plan while a fresh read is pending', async ({
  page,
}) => {
  let revoked = false
  let resume!: () => void
  const nextRead = new Promise<void>((resolve) => {
    resume = resolve
  })
  const original: State = {
    ...state,
    standups: [
      {
        id: 'original',
        status: 'ready',
        createdAt: new Date().toISOString(),
        validUntil: new Date(Date.now() + 3600000).toISOString(),
        recap: 'Contract stable',
        discussion: [],
        plan: {
          id: 'a'.repeat(64),
          title: 'Start the confidential adapter',
          steps: [],
          decision: 'proposed',
        },
      },
    ],
  }
  const { unexpected } = await frame(
    page,
    () => choices,
    async (c) => {
      if (c.body?.type === 'standup') {
        revoked = true
        return { message: 'Check access to both Jira issues before continuing.', refresh: true }
      }
      if (!revoked) return { state: original }
      await nextRead
      return { state: { ...state, issues: [] } }
    },
  )
  await button(page, 'Open assistant').click()
  await button(page, 'Standup').click()
  const prior = page.getByText('Start the confidential adapter')
  await expect(prior).toBeVisible()
  await button(page, 'Run standup').click()
  try {
    await expect(page.getByRole('dialog')).toContainText('Check access')
    await expect(prior).toHaveCount(0)
  } finally {
    resume()
  }
  await expect(page.getByText('The linked work is unavailable. Check Jira access.')).toBeVisible()
  await expect(button(page, 'Run standup')).toBeDisabled()
  await expect(prior).toHaveCount(0)
  expect(unexpected).toEqual([])
})

test('retry after an uncertain write reuses the command identifier in the same handoff', async ({
  page,
}) => {
  let calls = 0
  const { commands, unexpected } = await frame(
    page,
    () => choices,
    (command) => {
      if (command.body?.type === 'message' && calls++ === 0)
        return {
          message: 'Workspace unavailable. Check the latest state before trying again.',
          refresh: true,
        }
      return { state, reply: 'I saved a note.' }
    },
  )
  await button(page, 'Open assistant').click()
  await page.getByLabel('Message your assistant').fill('Remember the response format is stable.')
  await button(page, 'Send message').click()
  await expect(page.getByRole('alert')).toContainText('Workspace unavailable')
  await page.getByLabel('Message your assistant').fill('Remember the response format is stable.')
  await button(page, 'Send message').click()
  await expect(page.getByRole('log')).toContainText('I saved a note.')
  const writes = commands.filter((c) => c.body?.type === 'message')
  expect(writes).toHaveLength(2)
  expect(writes[0].body?.requestId).toBeTruthy()
  expect(writes[1]).toEqual(writes[0])
  expect(unexpected).toEqual([])
})

test('call setup, controls and hangup use the selected Jira handoff', async ({ page }) => {
  await mockPeer(page)
  const { commands, unexpected } = await frame(
    page,
    () => choices,
    (c) => {
      if (c.path === '/api/call-controls') return { controls: [] }
      return {
        state: { ...state, realtime: true },
        ...(c.body?.type === 'call' && {
          call: { id: 'chosen-call', sdp: 'mock-answer', seconds: 60, controls: true },
        }),
      }
    },
  )
  await button(page, 'Open assistant').click()
  await button(page, 'Start a call').click()
  await page.waitForFunction(() => !!window.voiceFixture.ready)
  await page.evaluate(() => window.voiceFixture.ready?.())
  await expect(button(page, 'Change Jira work')).toBeDisabled()
  await expect.poll(() => commands.some((c) => c.path === '/api/call-controls')).toBe(true)
  await button(page, 'End call').click()
  await expect.poll(() => commands.some((c) => c.body?.type === 'end')).toBe(true)
  await expect(button(page, 'Change Jira work')).toBeEnabled()
  expect(commands.every((c) => c.selection?.ticket === pair.ticket)).toBe(true)
  expect(commands.find((c) => c.body?.type === 'end')?.body).toMatchObject({ id: 'chosen-call' })
  expect(unexpected).toEqual([])
})

const startToken = 'L'.repeat(43)
const controlToken = 'C'.repeat(43)
const link = 'https://calls.invalid/voice/#' + startToken
const privateState: State = {
  ...state,
  project: 'Private',
  role: 'maya',
  names: { maya: 'You' },
  privateOnly: true,
  issues: [],
  openai: true,
  realtime: true,
}
const noTasks: JiraPicker = {
  mode: 'select',
  privateAvailable: true,
  issues: [],
  pairs: [],
  more: false,
}

test('the private assistant keeps chat, notes and calls separate without any Jira issues', async ({
  page,
}, info) => {
  await mockPeer(page)
  const { commands, unexpected } = await frame(
    page,
    () => noTasks,
    (command) => {
      if (command.path === '/api/call-controls') return { controls: [] }
      return {
        state: {
          ...privateState,
          notes: [
            {
              id: 'a',
              source: 'chat',
              text: 'Bring a notebook.',
              updatedAt: new Date().toISOString(),
              preview: [],
            },
          ],
        },
        reply: 'Of course.',
        ...(command.body?.type === 'call' && {
          call: { id: 'private-call', sdp: 'mock-answer', seconds: 60, controls: true },
        }),
      }
    },
  )
  const open = button(page, 'Open private assistant')
  await expect(open).toBeInViewport()
  await expect(open).toHaveAccessibleDescription(/stay separate/)
  expect(commands).toEqual([])
  await page.screenshot({ path: info.outputPath('private-entry.png') })
  await open.click()
  await expect(page.getByRole('heading', { name: 'Hello.' })).toBeVisible()
  await expect(page.getByRole('navigation').getByRole('button')).toHaveCount(2)
  await expect(page.locator('body')).not.toContainText(
    /handoff|standup|team may see|access is unavailable/i,
  )
  await page.screenshot({ path: info.outputPath('private-chat.png') })
  await page.getByLabel('Message your assistant').fill('Help me plan my day.')
  await button(page, 'Send message').click()
  await expect(page.getByRole('log')).toContainText('Of course.')
  await button(page, 'Start a call').click()
  await page.waitForFunction(() => !!window.voiceFixture.ready)
  await page.evaluate(() => window.voiceFixture.ready?.())
  await expect.poll(() => commands.some((c) => c.path === '/api/call-controls')).toBe(true)
  await button(page, 'End call').click()
  await expect.poll(() => commands.some((c) => c.body?.type === 'end')).toBe(true)
  await page.getByRole('button', { name: /^My notes/ }).click()
  await expect(page.getByText('Bring a notebook.')).toBeVisible()
  await expect(button(page, 'Edit')).toBeVisible()
  await expect(page.getByRole('button', { name: /share/i })).toHaveCount(0)
  expect(commands.every((c) => c.selection?.ticket === 'private')).toBe(true)
  await button(page, 'Change Jira work').click()
  await button(page, 'Choose Jira work').click()
  await expect(open).toBeVisible()
  expect(unexpected).toEqual([])
})

test('private calls offer a separate tab after a denied mic even if policy detection is missing', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 340, height: 640 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await mockPeer(page, 'NotAllowedError')
  await page.addInitScript(() => {
    for (const name of ['permissionsPolicy', 'featurePolicy'])
      Object.defineProperty(document, name, { value: undefined })
  })
  const tabs: unknown[] = []
  const { commands, unexpected } = await frame(
    page,
    () => ({ mode: 'unavailable', privateAvailable: true }),
    (c) => (c.path === '/api/voice-link' ? { voiceLink: link } : { state: privateState }),
    (location) => tabs.push(location),
  )
  await button(page, 'Open private assistant').click()
  await button(page, 'Start a call').click()
  await expect(page.getByText(/Allow microphone access/)).toBeVisible()
  expect(tabs).toEqual([])
  expect(commands).toEqual([
    { method: 'GET', path: '/api/state', selection: { ticket: 'private' } },
  ])
  await expect(button(page, 'Call in a new tab')).toBeInViewport()
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('private-retry.png') })
  await button(page, 'Call in a new tab').click()
  await expect.poll(() => tabs).toEqual([{ url: link, type: 'new-tab' }])
  expect(commands.at(-1)).toMatchObject({
    path: '/api/voice-link',
    selection: { ticket: 'private' },
  })
  expect(unexpected).toEqual([])
})

test('private and team responses cannot be substituted for each other', async ({ page }) => {
  const { unexpected } = await frame(
    page,
    () => ({ ...choices, privateAvailable: true }),
    (c) => ({ state: c.selection?.ticket === 'private' ? state : privateState }),
  )
  await button(page, 'Open private assistant').click()
  await expect(page.getByRole('status')).toContainText('Could not open your private assistant')
  await expect(page.getByText('Search API')).toHaveCount(0)
  await button(page, 'Change Jira work').click()
  await button(page, 'Open assistant').click()
  await expect(page.getByRole('status')).toContainText('Check Jira permissions')
  await expect(page.getByLabel('Message your assistant')).toHaveCount(0)
  expect(unexpected).toEqual([])
})

test('a host policy block offers a new tab only after a click and refreshes on return', async ({
  page,
}) => {
  await mockPeer(page)
  await page.addInitScript(() =>
    Object.defineProperty(document, 'permissionsPolicy', {
      value: { allowsFeature: (name: string) => name !== 'microphone' },
    }),
  )
  const tabs: unknown[] = []
  const { commands, unexpected } = await frame(
    page,
    () => choices,
    (c) =>
      c.path === '/api/voice-link'
        ? { voiceLink: link }
        : { state: { ...state, realtime: true }, language: { language: 'uk' }, reply: 'Привіт' },
    (location) => tabs.push(location),
  )
  await button(page, 'Open assistant').click()
  await expect(button(page, 'Call in a new tab')).toBeVisible()
  expect(tabs).toEqual([])
  await page.getByLabel('Message your assistant').fill('Привіт')
  await button(page, 'Send message').click()
  await expect(page.getByRole('log')).toContainText('Привіт')
  await button(page, 'Call in a new tab').click()
  await expect.poll(() => tabs).toEqual([{ url: link, type: 'new-tab' }])
  expect(commands.filter((c) => c.path === '/api/voice-link')).toEqual([
    {
      method: 'POST',
      path: '/api/voice-link',
      body: { language: 'uk' },
      selection: { ticket: pair.ticket },
    },
  ])
  expect(await page.evaluate(() => window.voiceFixture.constraints)).toBeUndefined()
  expect(await page.content()).not.toContain(startToken)
  const reads = commands.filter((c) => c.path === '/api/state').length
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect
    .poll(() => commands.filter((c) => c.path === '/api/state').length)
    .toBeGreaterThan(reads)
  expect(unexpected).toEqual([])
})

test('the fallback rejects a malformed link without exposing it or losing chat', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(document, 'featurePolicy', {
      value: { allowsFeature: () => false },
    }),
  )
  const { unexpected } = await frame(
    page,
    () => ({ mode: 'fixed' }),
    (c) =>
      c.path === '/api/voice-link'
        ? { voiceLink: link.replace('https:', 'http:') }
        : { state: { ...state, realtime: true } },
  )
  await button(page, 'Call in a new tab').click()
  await expect(page.getByText(/Could not open the call tab/)).toBeVisible()
  expect(await page.content()).not.toContain(startToken)
  await button(page, 'Use chat').click()
  await expect(page.getByLabel('Message your assistant')).toBeFocused()
  expect(unexpected).toEqual([])
})

async function callTab(page: Page, options: { denied?: boolean; expired?: boolean } = {}) {
  const unexpected: string[] = []
  const commands: unknown[] = []
  await mockPeer(page, options.denied ? 'NotAllowedError' : '')
  page.on('pageerror', (e) => unexpected.push(e.message))
  await page
    .context()
    .addCookies([{ name: 'session', value: 'sensitive', url: 'https://forge-ui.invalid' }])
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    if (
      url.origin !== 'https://forge-ui.invalid' ||
      !/^\/voice\/(?:start|controls|end)$/.test(path)
    )
      return staticBuild(route, '/voice/', unexpected)
    const headers = await request.allHeaders()
    commands.push({
      method: request.method(),
      path,
      body: request.postDataJSON(),
      auth: headers.authorization,
    })
    if (headers.cookie || headers.referer || url.search) unexpected.push('ambient data')
    if (headers.origin !== url.origin) unexpected.push('unexpected origin ' + headers.origin)
    if (options.expired)
      return route.fulfill({ status: 410, json: { message: 'Internal: ' + startToken } })
    if (path === '/voice/start')
      return route.fulfill({
        json: {
          call: { id: 'demo-call', sdp: 'mock-answer', seconds: 60, controls: true },
          token: controlToken,
        },
      })
    return route.fulfill({ json: path === '/voice/end' ? { ended: true } : { controls: [] } })
  })
  await page.goto('/voice/#' + startToken)
  await expect(button(page, 'Start a call')).toBeVisible()
  await expect(page).toHaveURL('https://forge-ui.invalid/voice/')
  await expect(page.getByLabel('Message your assistant')).toHaveCount(0)
  expect(commands).toEqual([])
  expect(await page.evaluate(() => window.voiceFixture.constraints)).toBeUndefined()
  return { commands, unexpected }
}

test('the voice page starts on request and rotates its single-use grant for controls and end', async ({
  page,
}, info) => {
  const { commands, unexpected } = await callTab(page)
  await page.screenshot({ path: info.outputPath('call-tab.png'), fullPage: true })
  await button(page, 'Start a call').click()
  await page.waitForFunction(() => !!window.voiceFixture.ready)
  await page.evaluate(() => window.voiceFixture.ready?.())
  await button(page, 'Mute mic').click()
  await expect(page.getByText('Mic muted')).toBeVisible()
  await expect.poll(() => commands.length).toBeGreaterThan(1)
  await button(page, 'End call').click()
  await expect(page.getByRole('heading', { name: 'Call ended' })).toBeVisible()
  expect(commands[0]).toEqual({
    method: 'POST',
    path: '/voice/start',
    auth: 'Bearer ' + startToken,
    body: { sdp: 'mock-offer' },
  })
  for (const poll of commands.slice(1, -1))
    expect(poll).toEqual({
      method: 'POST',
      path: '/voice/controls',
      auth: 'Bearer ' + controlToken,
      body: { id: 'demo-call', after: 0 },
    })
  expect(commands.at(-1)).toEqual({
    method: 'POST',
    path: '/voice/end',
    auth: 'Bearer ' + controlToken,
    body: { id: 'demo-call' },
  })
  await expect(button(page, 'Start a call')).toHaveCount(0)
  expect(
    await page.evaluate(() => [localStorage.length, sessionStorage.length, history.state]),
  ).toEqual([0, 0, null])
  await page.reload()
  await expect(page.getByText('Call link unavailable')).toBeVisible()
  expect(unexpected).toEqual([])
})

test('denying the microphone in the separate tab leaves the grant unused', async ({ page }) => {
  const { commands, unexpected } = await callTab(page, { denied: true })
  await button(page, 'Start a call').click()
  await expect(page.getByRole('alert')).toContainText('Allow microphone access')
  expect(commands).toEqual([])
  expect(unexpected).toEqual([])
})

test('a rejected grant stays private and asks for a fresh call from Jira', async ({ page }) => {
  const { commands, unexpected } = await callTab(page, { expired: true })
  await button(page, 'Start a call').click()
  await expect(page.getByRole('status')).toContainText('Return to Mesiteia in Jira')
  await expect(button(page, 'Start a call')).toHaveCount(0)
  expect(await page.content()).not.toContain(startToken)
  expect(commands).toHaveLength(1)
  expect(unexpected).toEqual([])
})

test('a direct issue action shows the verified handoff without calling and can switch to recent work', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1000, height: 640 })
  await mockPeer(page)
  const { commands, unexpected } = await frame(
    page,
    (assigned) => (assigned ? choices : { mode: 'direct', ticket: pair.ticket }),
    () => ({ state: { ...state, realtime: true } }),
  )
  await expect(button(page, 'Start a call')).toBeInViewport()
  await expect(page.getByText('Jira Cloud · APP-1 blocks APP-2 · Read-only')).toBeVisible()
  await expect(button(page, 'Open assistant')).toHaveCount(0)
  expect(commands).toEqual([
    { method: 'GET', path: '/api/state', selection: { ticket: pair.ticket } },
  ])
  expect(await page.evaluate(() => window.voiceFixture.constraints)).toBeUndefined()
  expect(
    await page.evaluate(() => JSON.stringify([sessionStorage, localStorage, location.href])),
  ).not.toContain(pair.ticket)
  await page.screenshot({ path: info.outputPath('jira-issue-action.png') })
  await button(page, 'Change Jira work').click()
  await button(page, 'Choose another handoff').click()
  await expect(page.getByRole('heading', { name: 'Choose a Jira handoff' })).toBeVisible()
  await expect(page.getByLabel('Backup task (optional)')).toBeVisible()
  expect(commands).toHaveLength(1)
  expect(unexpected).toEqual([])
})

test('an issue with several handoffs keeps the person in control and offers the full picker', async ({
  page,
}) => {
  const { commands, unexpected } = await frame(page, (assigned) =>
    assigned
      ? choices
      : {
          ...choices,
          focused: true,
          issues: [adapter],
          pairs: [pair, { ...pair, search: unknown, ticket: 'another-ticket' }],
        },
  )
  await expect(page.getByRole('heading', { name: 'Choose a handoff for this task' })).toBeVisible()
  await expect(button(page, 'Open assistant')).toHaveCount(2)
  await expect(page.getByLabel('Backup task (optional)')).toHaveCount(0)
  expect(commands).toEqual([])
  await button(page, 'Show my recent work').click()
  await expect(button(page, 'Open assistant')).toHaveCount(1)
  await button(page, 'Open assistant').click()
  await expect(page.getByRole('heading', { name: 'Hello, Dana.' })).toBeVisible()
  expect(commands[0]?.selection).toEqual({ ticket: pair.ticket })
  expect(unexpected).toEqual([])
})

test('a missing or inaccessible issue action offers recovery without opening any workspace', async ({
  page,
}) => {
  const outcomes = [
    { mode: 'unavailable', focused: true },
    { mode: 'select', issues: [], pairs: [], more: false, focused: true },
  ]
  const { commands, unexpected } = await frame(page, (assigned) =>
    assigned ? choices : outcomes.shift(),
  )
  await expect(page.getByRole('alert')).toContainText('permissions')
  await expect(button(page, 'Show my recent work')).toBeVisible()
  await button(page, 'Try again').click()
  await expect(page.getByRole('heading', { name: 'No handoff for this task' })).toBeVisible()
  await button(page, 'Show my recent work').click()
  await expect(button(page, 'Open assistant')).toBeVisible()
  expect(commands).toEqual([])
  expect(unexpected).toEqual([])
})

test('a fixed-team issue action explains that it opens the configured handoff and waits for a click', async ({
  page,
}) => {
  const { commands, unexpected } = await frame(page, () => ({ mode: 'configured' }))
  await expect(page.getByText(/can differ from the issue/)).toBeVisible()
  expect(commands).toEqual([])
  await button(page, 'Open configured handoff').click()
  await expect(page.getByRole('heading', { name: 'Hello, Dana.' })).toBeVisible()
  expect(commands).toEqual([{ method: 'GET', path: '/api/state' }])
  expect(unexpected).toEqual([])
})

for (const microphone of ['*', "'none'"]) {
  const action = microphone === '*' ? 'Start a call' : 'Call in a new tab'
  test(
    'a sandboxed issue action keeps fonts local and offers ' + action,
    async ({ page }, info) => {
      // Use actual cross-origin sandbox and browser permission policies. The
      // Jira host, resolver response and signed workspace state are simulated.
      await page.emulateMedia({ colorScheme: microphone === '*' ? 'light' : 'dark' })
      const { commands, unexpected } = await installHost(
        page,
        () => ({ mode: 'direct', ticket: pair.ticket }),
        () => ({ state: { ...state, openai: true, realtime: true } }),
      )
      await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (event) => {
          throw Error('Unexpected CSP violation for ' + event.violatedDirective)
        })
      })
      await page.route('https://jira.invalid/', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: `<iframe width="800" height="550" src="https://forge-ui.invalid/"
        sandbox="allow-downloads allow-forms allow-modals allow-pointer-lock allow-same-origin allow-scripts"
        allow="microphone ${microphone}"></iframe>`,
        }),
      )
      await page.goto('https://jira.invalid/')
      const modal = page.frameLocator('iframe')
      const button = modal.getByRole('button', { name: action, exact: true })
      await expect(button).toBeInViewport()
      await expect(button).toHaveAccessibleDescription(/team may see work updates for 48 hours/)
      await expect(modal.getByLabel('Message your assistant')).toBeInViewport({ ratio: 1 })
      expect(
        await button.evaluate(async () => {
          await document.fonts.ready
          return document.body.scrollWidth <= innerWidth
        }),
      ).toBe(true)
      await page.locator('iframe').screenshot({ path: info.outputPath('issue-modal.png') })
      expect(commands).toEqual([
        { method: 'GET', path: '/api/state', selection: { ticket: pair.ticket } },
      ])
      expect(unexpected).toEqual([])
    },
  )
}

test('a language correction leaves the active topic intact and New chat clears it', async ({
  page,
}) => {
  const topic = 'Weekend options in order — mountains or sea.'
  const continuation = '1'.repeat(64)
  const { commands } = await frame(
    page,
    () => noTasks,
    ({ body }) => {
      if (body?.type !== 'message') return { state: privateState }
      if (body.text === 'Українською, будь ласка.')
        return {
          state: privateState,
          languageChangedOnly: true,
          language: { language: 'uk' },
          reply: 'Добре.',
        }
      return { state: privateState, continuation, topic, reply: 'Which do you prefer?' }
    },
  )
  await button(page, 'Open private assistant').click()
  const send = async (text: string) => {
    await page.getByLabel('Message your assistant').fill(text)
    await button(page, 'Send message').click()
    await expect(page.getByLabel('Message your assistant')).toHaveValue('')
  }
  await send('Mountains or sea?')
  await send('Українською, будь ласка.')
  await send('Другий варіант.')
  expect(commands.at(-1)?.body).toMatchObject({
    text: 'Другий варіант.',
    language: { language: 'uk' },
    previous: {
      question: 'Mountains or sea?',
      answer: 'Which do you prefer?',
      context: continuation,
      topic,
    },
  })
  await button(page, 'New chat').click()
  await send('Привіт!')
  expect(commands.at(-1)?.body).not.toHaveProperty('previous')
  expect(commands.at(-1)?.body).not.toHaveProperty('language')
})
