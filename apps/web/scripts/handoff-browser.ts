import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium, expect, type Browser, type Page } from '@playwright/test'

export type Account = 'alex' | 'dana'
export type Scenario = 'manual' | 'automatic' | 'migration' | 'private'
type Invoke = (user: Account, call: { functionKey: string; payload?: unknown }) => Promise<unknown>
const assets = resolve(process.env.FORGE_UI_DIRECTORY ?? 'apps/forge/dist')
const origin = 'https://forge-ui.invalid'
const privateDetails = /Draft seven|second look|pass this on|Не згадуй/i
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true })

async function open(browser: Browser, user: Account, invoke: Invoke, privateOnly = false) {
  // browser.newPage creates an isolated browser context for each user.
  const page = await browser.newPage({ reducedMotion: 'reduce', serviceWorkers: 'block' })
  page.setDefaultTimeout(8000)
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin || !/^\/(?:assets\/)?[\w.-]*$/.test(url.pathname))
      return route.abort()
    return route.fulfill({ path: resolve(assets, url.pathname.slice(1) || 'index.html') })
  })
  await page.exposeFunction(
    'fixtureBridge',
    async (method: string, call: Parameters<Invoke>[1]) => {
      assert.equal(method, 'invoke')
      const reply = await invoke(user, call)
      if (user === 'dana') assert.doesNotMatch(JSON.stringify(reply), privateDetails)
      return reply
    },
  )
  await page.addInitScript(() => {
    Object.assign(window, { __bridge: { callBridge: Reflect.get(window, 'fixtureBridge') } })
  })
  await page.goto(origin)
  if (privateOnly) {
    await expect(page.getByRole('heading', { name: 'Jira handoffs' })).toBeVisible()
    await expect(button(page, 'Open private assistant')).toBeVisible()
    await expect(button(page, 'Open assistant')).toHaveCount(0)
    await button(page, 'Open private assistant').click()
    await expect(page.getByRole('heading', { name: 'Hello.' })).toBeVisible()
    return page
  }
  if (user === 'alex') {
    await expect(page.getByRole('heading', { name: 'Choose a Jira handoff' })).toBeVisible()
    await button(page, 'Open assistant').click()
  }
  // Dana opens the assigned issue directly, with no picker click.
  await expect(
    page.getByRole('heading', { name: user === 'alex' ? 'Hello, Alex.' : 'Hello, Dana.' }),
  ).toBeVisible()
  return page
}

async function share(
  page: Page,
  action: 'Edit' | 'New note',
  note: string,
  recipient: string,
  wording: string[],
) {
  await button(page, action).click()
  await page.getByRole('textbox', { name: 'Note', exact: true }).fill(note)
  await button(page, 'Save note').click()
  await button(page, 'Preview & share').click()
  const preview = page.getByRole('dialog')
  await expect(preview.getByRole('listitem')).toHaveText(wording)
  await expect(preview).not.toContainText(privateDetails)
  await button(page, '1h').click()
  await button(page, 'Share with ' + recipient).click()
  await expect(button(page, 'Review sharing')).toBeVisible()
}

async function standup(page: Page, title: string, detail = 'Keep the service disconnected') {
  await button(page, 'Run standup').click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible({ timeout: 15000 })
  await expect(page.locator('.plan')).toContainText(detail)
  await expect(page.locator('body')).not.toContainText(privateDetails)
}

async function say(page: Page, text: string) {
  const input = page.getByLabel('Message your assistant')
  await input.fill(text)
  await button(page, 'Send message').click()
  await expect(input).toHaveValue('')
  await expect(page.getByRole('log')).toContainText(text)
}

async function automatic(alex: Page, dana: Page) {
  await say(
    alex,
    'Remember the response format is stable. The cursor is fixed. Draft seven was a mess.',
  )
  const updates = alex.getByRole('log').locator('.shared-wording')
  await expect(updates).toContainText(
    'The response format is stable. The pagination cursor is stable.',
  )
  await expect(updates).not.toContainText(privateDetails)
  await button(dana, /^My notes/).click()
  await expect(dana.getByText('Your notebook is ready')).toBeVisible()
  await button(dana, 'Standup').click()
  await standup(dana, 'Hold the adapter', 'has not confirmed access to usable samples')
  await button(dana, 'Assistant').click()
  await say(dana, 'I can use sample responses for the adapter.')
  await button(dana, 'Standup').click()
  await standup(dana, 'Build the adapter with sample data')
  await expect(dana.locator('.plan p')).toContainText('the adapter owner can use samples')
  await say(alex, 'The cursor will change.')
  await expect(updates).toHaveCount(2)
  await expect(updates.first()).not.toContainText('pagination cursor')
  await expect(updates.last()).toContainText('The pagination cursor will change.')
  await standup(dana, 'Prepare adapter error tests')
  await expect(dana.locator('.plan p')).toContainText('The pagination cursor will change.')
  await updates.last().getByRole('button', { name: 'Withdraw sharing' }).click()
  await expect(updates).toHaveCount(1)
  await checkWithdrawal(dana)
}

async function migration(alex: Page, dana: Page) {
  await say(alex, "I am blocked. Don't pass this on.")
  await expect(alex.locator('.shared-wording')).toHaveCount(0)
  await say(alex, 'У мене є блокер. Не згадуй про це на дейліку.')
  await expect(alex.locator('.shared-wording')).toHaveCount(0)
  await button(dana, 'Standup').click()
  await standup(dana, 'Check the project dependency', 'REL-41 still blocks REL-42.')
  await dana.getByText('Team updates', { exact: true }).click()
  await expect(dana.locator('.meeting details[open] .exchange p')).toHaveText([
    'No confirmed update.',
    'No confirmed update.',
  ])
  await expect(dana.locator('.meeting')).not.toContainText('Work is blocked.')
  await say(alex, 'My task is complete.')
  await button(dana, 'Assistant').click()
  await say(dana, 'I am blocked.')
  await button(dana, 'Standup').click()
  await standup(dana, 'Identify what is still missing', 'REL-41 still blocks REL-42.')
  await expect(dana.locator('body')).not.toContainText(/adapter|cursor|pagination/i)
}

async function checkWithdrawal(dana: Page) {
  await button(dana, 'Jira work').click()
  await button(dana, 'Refresh').click()
  await expect(dana.getByText('In Progress', { exact: true })).toHaveCount(2)
  await button(dana, 'Standup').click()
  await expect(dana.getByText('This plan needs a fresh check')).toBeVisible()
  await expect(button(dana, 'Accept plan')).toHaveCount(0)
}

async function privateNotebook(browser: Browser, invoke: Invoke, assignIssues: () => void) {
  const alex = await open(browser, 'alex', invoke, true)
  await say(alex, 'Remember the response format is stable. Use the orchid notebook.')
  await expect(alex.locator('.shared-wording')).toHaveCount(0)
  await button(alex, 'Saved to My notes').click()
  await expect(alex.locator('.note-text')).toContainText('orchid notebook')
  await expect(button(alex, 'Preview & share')).toHaveCount(0)

  const dana = await open(browser, 'dana', invoke, true)
  await button(dana, /^My notes/).click()
  await expect(dana.getByText('Your notebook is ready')).toBeVisible()

  assignIssues()
  await button(alex, 'Change Jira work').click()
  await button(alex, 'Choose Jira work').click()
  await button(alex, 'Open assistant').click()
  await expect(alex.getByRole('heading', { name: 'Hello, Alex.' })).toBeVisible()
  await button(alex, /^My notes/).click()
  await expect(alex.getByText('Your notebook is ready')).toBeVisible()
  await button(alex, 'Assistant').click()
  await say(alex, 'Remember the blue binder.')
  await button(alex, 'Saved to My notes').click()
  await expect(alex.locator('.note-text')).toContainText('blue binder')

  await button(alex, 'Change Jira work').click()
  await button(alex, 'Choose another handoff').click()
  await button(alex, 'Open private assistant').click()
  await button(alex, /^My notes/).click()
  await expect(alex.locator('.note-text')).toHaveCount(1)
  await expect(alex.locator('.note-text')).toContainText('orchid notebook')
}

export async function rehearseHandoff(
  invoke: Invoke,
  scenario: Scenario,
  assignIssues: () => void,
) {
  assert.ok(
    existsSync(resolve(assets, 'index.html')),
    'Build the Forge UI with npm --prefix apps/forge run build',
  )
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  try {
    if (scenario === 'private') return await privateNotebook(browser, invoke, assignIssues)
    const alex = await open(browser, 'alex', invoke)
    const dana = await open(browser, 'dana', invoke)
    if (scenario === 'automatic') return await automatic(alex, dana)
    if (scenario === 'migration') return await migration(alex, dana)
    await alex.getByLabel('Message your assistant').fill('Remember the cursor needs a second look.')
    await button(alex, 'Send message').click()
    await button(alex, 'Saved to My notes').click()
    const stable = 'The response format is stable. The cursor is fixed. Draft seven was a mess.'
    await share(alex, 'Edit', stable, 'Dana', [
      'The response format is stable.',
      'The pagination cursor is stable.',
    ])
    await button(dana, /^My notes/).click()
    await expect(dana.getByText('Your notebook is ready')).toBeVisible()
    await share(dana, 'New note', 'I can use sample responses for the adapter.', 'Alex', [
      'The adapter can be tested with sample responses.',
    ])

    await button(dana, 'Standup').click()
    await standup(dana, 'Build the adapter with sample data')
    await dana.getByText('Detailed report', { exact: true }).click()
    const report = dana.locator('details[open]')
    await expect(report).toContainText('Has the staging check been completed?')
    await expect(report).toContainText('confirmed answer to share')

    await share(alex, 'Edit', stable.replace('is fixed', 'will change'), 'Dana', [
      'The response format is stable.',
      'The pagination cursor will change.',
    ])
    await standup(dana, 'Prepare adapter error tests')
    await button(alex, 'Review sharing').click()
    await button(alex, 'Withdraw sharing').click()
    await expect(button(alex, 'Preview & share')).toBeVisible()
    await checkWithdrawal(dana)
  } finally {
    await browser.close()
  }
}
