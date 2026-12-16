const assert = require('node:assert/strict')
const { mkdtemp, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { test } = require('node:test')
const { _electron } = require('../../web/node_modules/playwright')

async function launch(profile) {
  const env = { ...process.env }
  for (const key of Object.keys(env)) {
    if (key.startsWith('OPENAI_')) delete env[key]
  }
  return _electron.launch({
    executablePath: require('electron'),
    args: [
      '--user-data-dir=' + profile,
      '--use-fake-device-for-media-stream',
      '--mute-audio',
      resolve(__dirname, '..'),
    ],
    chromiumSandbox: true,
    env,
    timeout: 30000,
  })
}

test('desktop opens directly, keeps private notes and stops its protected service on exit', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'mesiteia-test-'))
  try {
    const instance = await launch(profile)
    let origin
    try {
      const page = await instance.firstWindow({ timeout: 30000 })
      page.setDefaultTimeout(10000)
      await page.getByRole('heading', { name: 'Hello, Maya.' }).waitFor()
      await page
        .getByRole('button', { name: 'Voice setup', exact: true })
        .waitFor()
      origin = new URL(page.url()).origin
      assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
      assert.equal(
        (
          await fetch(origin + '/api/session', {
            headers: { 'X-Mesiteia': '1' },
          })
        ).status,
        403,
      )
      assert.deepEqual(
        await page.evaluate(() => [
          typeof window.require,
          typeof window.process,
        ]),
        ['undefined', 'undefined'],
      )
      assert.equal(
        await instance.evaluate(({ app }) => app.getPath('userData')),
        profile,
      )
      assert.equal(
        await instance.evaluate(({ BrowserWindow }) => {
          const p =
            BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences()
          return (
            p.sandbox &&
            p.contextIsolation &&
            p.webSecurity &&
            !p.nodeIntegration &&
            !p.webviewTag
          )
        }),
        true,
      )
      assert.equal(
        await page.evaluate(
          () => window.open('data:text/plain,blocked') === null,
        ),
        true,
      )
      // The launch flag supplies synthetic devices. Exercise Electron's
      // permission handlers without a physical microphone or camera.
      assert.equal(
        await instance.evaluate(({ app }) =>
          app.commandLine.hasSwitch('use-fake-device-for-media-stream'),
        ),
        true,
      )
      assert.equal(
        await page.evaluate(async () => {
          const audio = await navigator.mediaDevices.getUserMedia({
            audio: true,
          })
          const alive = audio.getAudioTracks()[0].readyState === 'live'
          audio.getTracks().forEach((track) => track.stop())
          return alive
        }),
        true,
      )
      assert.equal(
        await page.evaluate(async () => {
          try {
            const video = await navigator.mediaDevices.getUserMedia({
              video: true,
            })
            video.getTracks().forEach((track) => track.stop())
            return 'allowed'
          } catch (error) {
            return error.name
          }
        }),
        'NotAllowedError',
      )
      await page
        .getByLabel('Message your assistant')
        .fill('Remember I’m away Friday to go snowboarding.')
      await page.getByRole('button', { name: 'Send message' }).click()
      await page
        .getByRole('log')
        .getByText(/Unavailable on Friday/)
        .waitFor()
      assert.doesNotMatch(
        await page.locator('.shared-wording').innerText(),
        /snowboard/,
      )
    } finally {
      await instance.close()
    }
    await assert.rejects(fetch(origin + '/api/session'))
    const restarted = await launch(profile)
    try {
      const page = await restarted.firstWindow({ timeout: 30000 })
      page.setDefaultTimeout(10000)
      await page
        .getByRole('button', { name: /^My notes/ })
        .first()
        .click()
      await page
        .getByText(/snowboarding/)
        .first()
        .waitFor()
    } finally {
      await restarted.close()
    }
  } finally {
    await rm(profile, { recursive: true, force: true })
  }
})
