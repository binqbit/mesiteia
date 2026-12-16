import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium, expect, type Browser, type Page } from '@playwright/test'

export type Account = 'alex' | 'dana'
type Invoke = (user: Account, call: { functionKey: string; payload?: unknown }) => Promise<unknown>
const assets = resolve(process.env.FORGE_UI_DIRECTORY ?? 'apps/forge/dist')
const origin = 'https://forge-ui.invalid'
const privateDetails = /Draft seven|second look/i
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true })

async function open(browser: Browser, user: Account, invoke: Invoke) {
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

async function standup(page: Page, title: string) {
  await button(page, 'Run standup').click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible({ timeout: 15000 })
  await expect(page.locator('.plan')).toContainText('Keep the service disconnected')
  await expect(page.locator('body')).not.toContainText(privateDetails)
}

export async function rehearseHandoff(invoke: Invoke) {
  assert.ok(
    existsSync(resolve(assets, 'index.html')),
    'Build the Forge UI with npm --prefix apps/forge run build',
  )
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  try {
    const alex = await open(browser, 'alex', invoke)
    const dana = await open(browser, 'dana', invoke)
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
    await button(dana, 'Jira work').click()
    await button(dana, 'Refresh').click()
    await expect(dana.getByText('In Progress', { exact: true })).toHaveCount(2)
    await button(dana, 'Standup').click()
    await expect(dana.getByText('This plan needs a fresh check')).toBeVisible()
    await expect(button(dana, 'Accept plan')).toHaveCount(0)
  } finally {
    await browser.close()
  }
}
