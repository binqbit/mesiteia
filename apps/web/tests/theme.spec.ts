import { expect, test, type Page } from '@playwright/test'

const themeButton = (page: Page) => page.getByRole('button', { name: /^Theme,/ })

async function expectPalette(page: Page, choice: 'dark' | 'light') {
  const root = page.locator('html')
  await expect(root).toHaveCSS('color-scheme', choice)
  await expect(root).toHaveCSS(
    'background-color',
    choice === 'dark' ? 'rgb(29, 28, 27)' : 'rgb(252, 251, 248)',
  )
}

test('System follows the browser, keyboard choice persists before React loads and can be cleared', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  await expectPalette(page, 'dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await expectPalette(page, 'light')

  const button = themeButton(page)
  await button.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitemradio', { name: 'System' })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(page.getByRole('menuitemradio', { name: 'Dark' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
  await expectPalette(page, 'light')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('End')
  await page.keyboard.press('Space')
  await expect(button).toBeFocused()
  await expectPalette(page, 'dark')

  // Delay application JavaScript so a late correction cannot mask a first-paint error.
  let resume!: () => void
  const waiting = new Promise<void>((resolve) => {
    resume = resolve
  })
  await page.route('**/*', async (route) => {
    const request = route.request()
    if (request.resourceType() === 'script' && !request.url().endsWith('/theme.js')) await waiting
    await route.continue()
  })
  try {
    await page.reload({ waitUntil: 'commit' })
    await expectPalette(page, 'dark')
    await expect(button).toHaveCount(0)
  } finally {
    resume()
  }
  await expect(button).toHaveAccessibleName('Theme, Dark')
  await button.click()
  await page.getByRole('menuitemradio', { name: 'System' }).click()
  await expectPalette(page, 'light')
  await page.reload()
  await page.emulateMedia({ colorScheme: 'dark' })
  await expectPalette(page, 'dark')
})

test('An unavailable preference store does not block a theme change on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 660 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage blocked', 'SecurityError')
      },
    }),
  )
  await page.goto('/')
  await themeButton(page).click()
  await expect(page.getByRole('menu')).toBeInViewport({ ratio: 1 })
  await page.getByRole('menuitemradio', { name: 'Light' }).click()
  await expectPalette(page, 'light')
  await page.reload()
  await expectPalette(page, 'dark')
})

test('A shared theme preference applies to the landing page and the workspace without losing drafts', async ({
  page,
  baseURL,
  context,
}) => {
  expect(['localhost', '127.0.0.1', '[::1]']).toContain(new URL(baseURL!).hostname)
  await page.goto('/')
  await themeButton(page).click()
  await page.getByRole('menuitemradio', { name: 'Dark' }).click()
  const headers = { 'X-Mesiteia': '1' }
  const session = await page.request.post('/api/session', { headers, data: { workspace: 'alder' } })
  await expect(session).toBeOK()
  try {
    const workspace = await context.newPage()
    await workspace.setViewportSize({ width: 320, height: 660 })
    await workspace.goto('/#/workspace')
    await expectPalette(workspace, 'dark')
    const draft = workspace.getByLabel('Message your assistant')
    await draft.fill('Unsaved draft')
    await themeButton(workspace).click()
    await expect(workspace.getByRole('menu')).toBeInViewport({ ratio: 1 })
    await workspace.getByRole('menuitemradio', { name: 'Light' }).click()
    await expectPalette(workspace, 'light')
    await expectPalette(page, 'light')
    await expect(draft).toHaveValue('Unsaved draft')
    await workspace.close()
  } finally {
    await page.request.delete('/api/session', { headers })
  }
})
