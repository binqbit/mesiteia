import { randomUUID } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'
import type { Result } from '../../../libs/common/contract'

const headers = { 'X-Mesiteia': '1', 'X-Mesiteia-Workspace': 'alder' }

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
  await expect(
    await page.request.post('/api/session', { headers, data: { workspace: 'alder' } }),
  ).toBeOK()
  await resetTestSpace(page)
  await page.goto('/#/workspace')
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

test('Chat automatically shares availability without the reason and the owner can change or revoke it', async ({
  page,
}) => {
  const message = 'Remember I’m away Friday to go snowboarding.'
  await page.getByLabel('Message your assistant').fill(message)
  const offlineRequest = page.waitForRequest('**/api/action')
  await button(page, 'Send message').click()
  expect((await offlineRequest).postDataJSON()).toMatchObject({
    type: 'message',
    source: 'chat',
    useOpenAI: false,
  })
  const wording = page.getByRole('log').locator('small').filter({ hasText: 'Shared automatically' })
  await expect(wording).toContainText('Unavailable on Friday.')
  await expect(wording).not.toContainText('snowboarding')
  await button(page, 'Saved to My notes').click()
  await page.getByRole('searchbox').fill('snowboarding')
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article')).toContainText('Shared automatically')
  await expect(page.getByRole('article')).toContainText('Unavailable on Friday.')
  await button(page, 'Review sharing').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Unavailable on Friday.')
  await expect(dialog).not.toContainText('snowboarding')
  await button(page, 'Withdraw sharing').click()
  await expect(page.getByRole('article')).toContainText('Private')
  await button(page, 'Preview & share').click()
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

test('Chat memory survives a reload, can be removed and leaves private notes intact', async ({
  page,
}) => {
  await button(page, 'Plan my day').click()
  await button(page, 'Send message').click()
  await expect(page.getByRole('log')).toContainText('The adapter needs')
  await page.reload()
  await button(page, /^My notes/).click()
  await button(page, 'Memory').click()
  const memory = page.getByRole('region', { name: 'Private memory' })
  await memory.getByText('Chat memory · 1').click()
  await expect(memory).toContainText('Discussed the next work step and open dependencies.')
  await expect(memory).not.toContainText('What should I work on next?')
  await button(page, /^Remove chat memory from/).click()
  await button(page, 'Remove memory').click()
  await expect(memory.getByText('Chat memory · 1')).toHaveCount(0)
  await page.reload()
  await button(page, /^My notes/).click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await button(page, 'Memory').click()
  await expect(memory).toBeVisible()
  await expect(memory).not.toContainText('Discussed the next work step')
})

test('Withdrawing a note updates both sides of an agent conversation', async ({ page }) => {
  await button(page, 'Open standup').click()
  await button(page, 'Agent messages').click()
  const dialog = page.getByRole('dialog')
  const thread = dialog.getByRole('region', { name: 'Recent agent messages' })
  await dialog.getByRole('combobox', { name: 'Topic' }).selectOption('adapter')
  await button(page, 'Send to agent').click()
  const answer = 'The adapter can be tested with sample responses.'
  await expect(thread).toContainText(answer)
  await page.keyboard.press('Escape')
  await button(page, 'Switch to Sam').click()
  await expect(button(page, 'Switch to Maya')).toBeVisible()
  await button(page, 'Agent messages').click()
  await expect(thread).toContainText(answer)
  await page.keyboard.press('Escape')
  await button(page, /^My notes/).click()
  await button(page, 'Review sharing').click()
  await button(page, 'Withdraw sharing').click()
  await expect(dialog).toHaveCount(0)
  await button(page, 'Standup').click()
  await button(page, 'Agent messages').click()
  await expect(thread).toContainText('For you to confirm')
  await expect(thread).not.toContainText(answer)
  await page.keyboard.press('Escape')
  await button(page, 'Switch to Maya').click()
  await expect(button(page, 'Switch to Sam')).toBeVisible()
  await button(page, 'Agent messages').click()
  await expect(thread).toContainText('I don’t have a confirmed answer to share.')
  await expect(thread).not.toContainText(answer)
  await expect(thread).not.toContainText('For you to confirm')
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
  const desktop = page.viewportSize()!
  for (const [width, height] of [[320, 568], [800, 360]]) {
    await page.setViewportSize({ width, height })
    await expect(page.getByLabel('File excerpt')).toBeInViewport({ ratio: 1 })
    await expect(button(page, 'Use excerpt')).toBeInViewport({ ratio: 1 })
  }
  await page.setViewportSize(desktop)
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
  await expect(daily).toBeChecked()
  await daily.click()
  await expect(daily).not.toBeChecked()
  await button(page, 'Switch to Sam').click()
  await expect(daily).toBeChecked()
  await expect(daily).toHaveAccessibleDescription(/Waiting for Maya/)
  await button(page, 'Switch to Maya').click()
  await expect(daily).not.toBeChecked()
  await daily.click()
  await expect(daily).toBeChecked()
  await button(page, 'Switch to Sam').click()
  await expect(button(page, 'Switch to Maya')).toBeVisible()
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
  await expect(daily).toBeChecked()
  await expect(page.getByText('Can the adapter start today?')).toBeVisible()
})

for (const failure of [
  'dropped connection',
  'workspace unavailable',
  'access interruption',
] as const) {
  test('Retry after commit saves just one note despite ' + failure, async ({ page }) => {
    const message = page.getByLabel('Message your assistant')
    const text = 'Remember the team prefers a short email.'
    await page.route(
      '**/api/action',
      async (route) => {
        const committed = await route.fetch()
        await expect(committed).toBeOK()
        if (failure === 'dropped connection') return route.abort()
        await route.fulfill({
          status: failure === 'workspace unavailable' ? 503 : 403,
          json: { message: failure },
        })
      },
      { times: 1 },
    )
    await message.fill(text)
    await button(page, 'Send message').click()
    if (failure === 'access interruption') {
      await button(page, 'Try again').click()
      await message.fill(text)
    } else {
      await expect(page.getByRole('alert')).toContainText(
        failure === 'dropped connection' ? 'Connection interrupted' : failure,
      )
      await expect(message).toHaveValue(text)
    }
    // A successful intervening command must not consume the failed intent.
    await button(page, 'Open standup').click()
    const schedule = page.getByRole('switch', { name: 'Daily standup' })
    await expect(schedule).toBeChecked()
    await schedule.click()
    await expect(schedule).not.toBeChecked()
    await button(page, 'Assistant').click()
    await button(page, 'Send message').click()
    await expect(page.getByRole('log')).toContainText('already received')
    await button(page, /^My notes/).click()
    await page.getByRole('searchbox').fill('short email')
    await expect(page.getByRole('article')).toHaveCount(1)
  })
}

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

test('A superseded plan cannot be accepted from a stale browser tab', async ({ page }) => {
  await button(page, 'Open standup').click()
  await button(page, 'Run standup').click()
  await expect(button(page, 'Accept plan')).toBeVisible({ timeout: 15000 })
  const change = await page.request.post('/api/action', {
    headers,
    data: { type: 'check', check: 'passed', requestId: randomUUID() },
  })
  await expect(change).toBeOK()
  await button(page, 'Accept plan').click()
  await expect(page.getByRole('alert')).toContainText('plan is out of date')
  await expect(page.getByText('This plan needs a fresh check')).toBeVisible()
  await expect(button(page, 'Accept plan')).toHaveCount(0)
  await expect(page.getByText('accepted', { exact: true })).toHaveCount(0)
})

test('Chat follows sustained speech, keeps work quotes intact and starts fresh in a new chat', async ({
  page,
}) => {
  const replies = page.getByRole('log').locator('.reply p')
  async function ask(message: string, lang: string, expected: RegExp) {
    const count = await replies.count()
    await page.getByLabel('Message your assistant').fill(message)
    await button(page, 'Send message').click()
    await expect(replies).toHaveCount(count + 1)
    await expect(replies.last()).toHaveAttribute('lang', lang)
    await expect(replies.last()).toContainText(expected)
  }
  await ask('Покажи мені мої завдання в Jira.', 'uk', /Твої завдання в Jira/)
  await ask('Thank you!', 'uk', /Будь ласка\./)
  await ask('Спитай у Сема, що там по адаптеру?', 'uk', /Асистент Sam · Адаптер можна перевірити/)
  await ask('Давай далі російською.', 'ru', /продолжим на русском/)
  await ask('Покажи мои задачи', 'ru', /Твои задачи в Jira/)
  await expect(replies.nth(2)).toContainText('Асистент Sam')
  await ask('Could you show me all the issues on the board?', 'ru', /Твои задачи в Jira/)
  await ask('What should I work on next and where should I start?', 'en', /The adapter needs/)
  await button(page, 'New chat').click()
  await expect(page.getByRole('heading', { name: 'Hello, Maya.' })).toBeVisible()
  await ask('Вітаю!', 'uk', /Привіт, Maya/)
  await checkWidth(page)
})

test('keyboard dialogs restore focus and a drag beyond the editor keeps the note', async ({
  page,
}) => {
  await button(page, /^My notes/).press('Enter')
  const create = button(page, 'New note')
  await create.press('Enter')
  const editor = page.getByRole('textbox', { name: 'Note', exact: true })
  await expect(editor).toBeFocused()
  await editor.fill('Keep this draft.')
  const box = (await editor.boundingBox())!
  await page.mouse.move(box.x + 30, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(8, 8, { steps: 12 })
  await page.mouse.up()
  await expect(editor).toHaveValue('Keep this draft.')
  await page.keyboard.press('Escape')
  await expect(create).toBeFocused()

  const review = button(page, 'Review sharing')
  await review.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(review).toBeFocused()
  const edit = button(page, 'Edit')
  await edit.press('Enter')
  await expect(editor).toBeFocused()
  await page.mouse.click(8, 8)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(edit).toBeFocused()
})

test('the offline demo keeps chat and attachments in view even in landscape', async ({ page }) => {
  for (const [width, height] of [[320, 568], [800, 550], [800, 360]]) {
    await page.setViewportSize({ width, height })
    await expect(page.getByLabel('Message your assistant')).toBeInViewport({ ratio: 1 })
    await expect(button(page, 'Attach file')).toBeInViewport({ ratio: 1 })
    await expect(button(page, 'Send message')).toBeInViewport({ ratio: 1 })
    await checkWidth(page)
  }
})

test('a short workspace reveals a manually requested plan without interrupting other work', async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 360 })
  await button(page, 'Open standup').click()
  await button(page, 'Run standup').click()
  const plan = page.getByRole('heading', { name: 'Verify the search contract' })
  await expect(plan).toBeInViewport({ ratio: 1, timeout: 15000 })
  await expect(plan).toBeFocused()
  await button(page, 'Run standup').click()
  await button(page, 'Agent messages').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(plan).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('dialog').locator(':focus')).toHaveCount(1)
})
