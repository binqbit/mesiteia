import { test, expect, type Page } from '@playwright/test'
import type { Action, State } from '../../../libs/common/contract'
import type { VoiceControl } from '../../../libs/common/voice'

import { mockPeer, type Fixture } from './peer'

// Isolate these tests from credentials, real microphones and every API request.
async function workspace(page: Page, realtime = false, controls = false) {
  const actions: Action[] = []
  const state: State = {
    project: 'Alder',
    mode: 'DEMO',
    role: 'maya',
    names: { maya: 'Maya', sam: 'Sam' },
    notes: [],
    issues: [],
    standups: [],
    check: 'pending',
    scheduled: false,
    partnerScheduled: false,
    openai: realtime,
    realtime,
  }
  await page.route('**/api/**', async (route) => {
    const request = route.request()
    if (request.url().endsWith('/api/session'))
      return route.fulfill({ json: { workspace: 'alder' } })
    if (request.method() === 'GET') return route.fulfill({ json: { state } })
    const action = request.postDataJSON() as Action
    actions.push(action)
    const call =
      action.type === 'call'
        ? { id: 'private-call', sdp: 'mock-answer', seconds: 60, controls }
        : undefined
    return route.fulfill({
      json: { state, call, reply: 'Your next step is to check the build.' },
    })
  })
  await page.goto('/#/workspace')
  return { actions, state }
}

type DeviceLanguages = {
  preferred?: string[]
  installed?: string[]
  voices?: string[]
}

async function localSpeech(page: Page, languages: DeviceLanguages = {}) {
  await page.addInitScript(({ preferred, installed, voices }) => {
    if (preferred) {
      Object.defineProperty(navigator, 'language', { value: preferred[0] })
      Object.defineProperty(navigator, 'languages', { value: preferred })
    }
    const fixture: Fixture = {
      starts: 0,
      playback: [],
      inputLocales: [],
      outputLocales: [],
    }
    window.voiceFixture = fixture
    class LocalSpeech {
      lang = ''
      private local = false
      get processLocally() {
        return this.local
      }
      set processLocally(value: boolean) {
        this.local = value
      }
      static async available(options: {
        processLocally: boolean
        langs: string[]
      }) {
        if (!options.processLocally || options.langs.length !== 1)
          throw new Error('Online recognition is forbidden')
        return !installed || installed.includes(options.langs[0])
          ? 'available'
          : 'downloadable'
      }
      onstart!: () => void
      onresult!: (event: unknown) => void
      start() {
        if (!this.local) throw new Error('Online recognition is forbidden')
        fixture.starts++
        fixture.inputLocales?.push(this.lang)
        fixture.speak = (transcript = 'Check the build.') =>
          this.onresult({
            results: [{ isFinal: true, 0: { transcript } }],
          })
        this.onstart()
      }
      abort() {}
    }
    Object.defineProperty(window, 'SpeechRecognition', { value: LocalSpeech })
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class {
        constructor(public text: string) {}
      },
    })
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices() {
          return [
            { lang: 'en-US', localService: false },
            { lang: 'uk-UA', localService: false },
            ...(voices ?? ['en-US']).map((lang) => ({
              lang,
              localService: true,
            })),
          ]
        },
        speak(output: SpeechSynthesisUtterance) {
          if (!output.voice?.localService)
            throw new Error('Online playback is forbidden')
          fixture.playback.push(output.text)
          fixture.outputLocales?.push(output.lang)
          queueMicrotask(() =>
            output.onend?.(new Event('end') as SpeechSynthesisEvent),
          )
        },
        cancel() {},
      },
    })
  }, languages)
}

test('local speech starts in one click and ignores late results after mute or end', async ({
  page,
}) => {
  await localSpeech(page)
  const { actions } = await workspace(page)
  await expect(page.getByRole('button', { name: 'Start a call' })).toBeVisible()
  expect(await page.evaluate(() => window.voiceFixture.starts)).toBe(0)
  await page.getByRole('button', { name: 'Start a call' }).click()
  await expect(page.getByText('Listening', { exact: true })).toBeVisible()
  await page.evaluate(() => window.voiceFixture.speak?.())
  await expect
    .poll(() => page.evaluate(() => window.voiceFixture.starts))
    .toBe(2)
  expect(await page.evaluate(() => window.voiceFixture.playback)).toEqual([
    'Your next step is to check the build.',
  ])
  await page.getByRole('button', { name: 'Mute mic', exact: true }).click()
  await page.evaluate(() => window.voiceFixture.speak?.())
  await page.getByRole('button', { name: 'Unmute mic' }).click()
  await expect
    .poll(() => page.evaluate(() => window.voiceFixture.starts))
    .toBe(3)
  await page.getByRole('button', { name: 'End call' }).click()
  await page.evaluate(() => window.voiceFixture.speak?.())
  await expect(page.getByRole('button', { name: 'Start a call' })).toBeVisible()
  expect(actions).toEqual([
    expect.objectContaining({
      type: 'message',
      source: 'voice',
      useOpenAI: false,
      text: 'Check the build.',
    }),
  ])
})

test('on-device audio follows the conversation and can translate a reply without changing recognition', async ({
  page,
}) => {
  await localSpeech(page, {
    preferred: ['uk-UA', 'en-US'],
    installed: ['uk-UA', 'en-US', 'ru-RU'],
    voices: ['en-US', 'uk-UA', 'ru-RU'],
  })
  const { state } = await workspace(page)
  const turns = [
    [
      'Підкажи, що сьогодні в мене за планом?',
      'Спочатку перевір збірку.',
      'uk',
      'uk',
    ],
    ['Okay, sounds good.', 'Тоді почнемо.', 'uk', 'uk'],
    ['Як сказати це англійською?', 'Let’s get started.', 'uk', 'en'],
    ['Давай далі російською.', 'Хорошо.', 'ru', 'ru'],
  ]
  let received = 0
  await page.route('**/api/action', (route) => {
    const previous = turns[received - 1]
    const [text, reply, language, spokenLanguage] = turns[received++]
    expect(route.request().postDataJSON()).toMatchObject({
      type: 'message',
      source: 'voice',
      text,
      ...(previous && { language: { language: previous[2] } }),
    })
    return route.fulfill({
      json: { state, reply, language: { language }, spokenLanguage },
    })
  })
  await page.getByRole('button', { name: 'Start a call' }).click()
  await expect(
    page.getByText('On-device recognition · Ukrainian'),
  ).toBeVisible()
  for (const [i, [text]] of turns.entries()) {
    await page.evaluate((text) => window.voiceFixture.speak?.(text), text)
    await expect
      .poll(() => page.evaluate(() => window.voiceFixture.starts))
      .toBe(i + 2)
  }
  await expect(page.getByText('On-device recognition · Russian')).toBeVisible()
  expect(await page.evaluate(() => window.voiceFixture.inputLocales)).toEqual([
    'uk-UA',
    'uk-UA',
    'uk-UA',
    'uk-UA',
    'ru-RU',
  ])
  expect(await page.evaluate(() => window.voiceFixture.outputLocales)).toEqual([
    'uk-UA',
    'uk-UA',
    'en-US',
    'ru-RU',
  ])
  await page.getByRole('button', { name: 'End call' }).click()
  await page.getByRole('button', { name: 'Start a call' }).click()
  await expect(page.getByText('On-device recognition · Russian')).toBeVisible()
  await page.getByRole('button', { name: 'End call' }).click()
  await page.getByRole('button', { name: 'New chat' }).click()
  await page.getByRole('button', { name: 'Start a call' }).click()
  await expect(
    page.getByText('On-device recognition · Ukrainian'),
  ).toBeVisible()
  await page.getByRole('button', { name: 'End call' }).click()
})

test('missing Ukrainian packs or voices keep the working input and text reply without remote speech', async ({
  page,
}) => {
  await localSpeech(page, {
    preferred: ['uk-UA', 'en-GB'],
    installed: ['en-US'],
    voices: ['en-US'],
  })
  const { state } = await workspace(page)
  const reply = 'Добре, продовжимо українською.'
  await page.route('**/api/action', (route) =>
    route.fulfill({
      json: {
        state,
        reply,
        language: { language: 'uk' },
        spokenLanguage: 'uk',
      },
    }),
  )
  await page.getByRole('button', { name: 'Start a call' }).click()
  await expect(page.getByText('On-device recognition · English')).toBeVisible()
  await page.evaluate(() =>
    window.voiceFixture.speak?.('Please reply in Ukrainian.'),
  )
  await expect(page.getByText(reply)).toBeVisible()
  await expect(page.getByText(/No matching local voice/)).toBeVisible()
  await expect(page.getByText('On-device recognition · English')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => window.voiceFixture.inputLocales))
    .toEqual(['en-US', 'en-US'])
  expect(await page.evaluate(() => window.voiceFixture.playback)).toEqual([])
  await page.getByRole('button', { name: 'End call' }).click()
})

test('a missing device pack never starts recognition and chat remains usable', async ({
  page,
}) => {
  await localSpeech(page, { installed: [] })
  const { actions } = await workspace(page)
  await page.getByRole('button', { name: 'Voice setup' }).click()
  await expect(page.getByRole('dialog')).toContainText('OPENAI_API_KEY')
  await expect(page.getByRole('dialog')).toContainText('preferred languages')
  await expect(page.getByRole('button', { name: 'Start a call' })).toHaveCount(
    0,
  )
  await page.getByRole('button', { name: 'Use chat' }).click()
  await page
    .getByRole('textbox', { name: 'Message your assistant' })
    .fill('Check the build.')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(
    page.getByText('Your next step is to check the build.'),
  ).toBeVisible()
  expect(await page.evaluate(() => window.voiceFixture.starts)).toBe(0)
  expect(actions).toEqual([
    expect.objectContaining({ type: 'message', source: 'chat' }),
  ])
})

test('Realtime keeps the microphone gated until connection and stops it on end', async ({
  page,
}) => {
  await page.setViewportSize({ width: 670, height: 320 })
  await mockPeer(page)
  const { actions, state } = await workspace(page, true)
  await expect(page.getByRole('button', { name: 'Start a call' })).toBeVisible()
  await expect(page.getByText(/Audio goes to OpenAI/)).toBeVisible()
  expect(
    await page.evaluate(() => window.voiceFixture.microphone),
  ).toBeUndefined()
  expect(actions).toEqual([])
  await page.getByRole('button', { name: 'Start a call' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.waitForFunction(() => !!window.voiceFixture.ready)
  expect(
    await page.evaluate(() => window.voiceFixture.constraints),
  ).toMatchObject({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
    video: false,
  })
  const enabled = () =>
    page.evaluate(() => window.voiceFixture.microphone?.enabled)
  expect(await enabled()).toBe(false)
  const mute = page.getByRole('button', { name: 'Mute mic', exact: true })
  await expect(mute).toBeDisabled()
  await expect(mute).toHaveAccessibleDescription('Mic off')
  await page.evaluate(() => window.voiceFixture.ready?.())
  await expect(page.getByText(/Say hello or ask a question/)).toBeVisible()
  await expect(mute).toHaveAccessibleDescription('Mic on')
  await expect(page.getByRole('timer')).toContainText('left')
  await expect(page.getByRole('timer')).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'New chat' })).toHaveCount(0)
  // A reservation can consume the remaining allowance for a second call.
  state.realtime = false
  state.openai = false
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.getByText(/Rule-based chat/)).toBeVisible()
  expect(await enabled()).toBe(true)
  const end = page.getByRole('button', { name: 'End call' })
  await expect(end).toBeInViewport({ ratio: 1 })
  const position = await end.boundingBox()
  await page.getByRole('button', { name: 'Mute mic', exact: true }).click()
  expect(await enabled()).toBe(false)
  await expect(page.getByText(/Say hello or ask a question/)).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Unmute mic' }),
  ).toHaveAccessibleDescription('Mic muted')
  await expect(page.getByText('You’re muted', { exact: true })).toBeVisible()
  expect(await end.boundingBox()).toEqual(position)
  await page.getByRole('button', { name: 'Unmute mic' }).click()
  expect(await enabled()).toBe(true)
  await page.getByRole('button', { name: 'End call' }).click()
  expect(
    await page.evaluate(() => window.voiceFixture.microphone?.readyState),
  ).toBe('ended')
  await expect
    .poll(() => actions)
    .toEqual([
      expect.objectContaining({ type: 'call', sdp: 'mock-offer' }),
      expect.objectContaining({ type: 'end', id: 'private-call' }),
    ])
})

for (const [code, message] of [
  ['NotAllowedError', /Allow microphone access/],
  ['NotFoundError', /No microphone was found/],
  ['NotReadableError', /microphone is busy/],
] as const) {
  test(
    'a microphone failure before setup has no paid side effects (' + code + ')',
    async ({ page }) => {
      await mockPeer(page, code)
      const { actions } = await workspace(page, true)
      await page.getByRole('button', { name: 'Start a call' }).click()
      await expect(page.getByText(message)).toBeVisible()
      await expect(page.getByText(/Private device details/)).toHaveCount(0)
      await page.getByRole('button', { name: 'Use chat' }).click()
      await expect(
        page.getByRole('textbox', { name: 'Message your assistant' }),
      ).toBeFocused()
      expect(actions).toEqual([])
    },
  )
}

test('a rejected call shows the public API reason and releases local audio', async ({
  page,
}) => {
  await mockPeer(page)
  await workspace(page, true)
  const message =
    'OpenAI denied Realtime access. Check the project’s voice model access.'
  await page.route('**/api/action', (route) =>
    route.fulfill({ status: 422, json: { message } }),
  )
  await page.getByRole('button', { name: 'Start a call' }).click()
  await expect(page.getByText(/OpenAI denied Realtime access/)).toBeVisible()
  expect(
    await page.evaluate(() => window.voiceFixture.microphone?.readyState),
  ).toBe('ended')
  await expect(page.getByRole('button', { name: 'End call' })).toHaveCount(0)
})

test('voice control requests reveal reply volume on demand and keep quiet mode distinct from muting', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 580 })
  await mockPeer(page)
  const { actions } = await workspace(page, true, true)
  const controls: VoiceControl[] = []
  const reads: { id: string; after: number }[] = []
  await page.route('**/api/call-controls', (route) => {
    reads.push(route.request().postDataJSON())
    // Redeliver older commands to check exactly-once effects within the call.
    return route.fulfill({ json: { controls } })
  })
  await page.getByRole('button', { name: 'Start a call' }).click()
  await page.waitForFunction(() => !!window.voiceFixture.ready)
  await page.evaluate(() => window.voiceFixture.ready?.())
  const end = page.getByRole('button', { name: 'End call' })
  const volume = page.getByRole('slider', { name: 'Reply volume' })
  await expect(volume).not.toBeVisible()
  await expect(end).toBeInViewport({ ratio: 1 })
  const position = await end.boundingBox()
  controls.push({ seq: 1, action: 'quieter' })
  await expect(volume).toHaveValue('80')
  expect(reads[0]).toEqual({ id: 'private-call', after: 0 })
  expect(await end.boundingBox()).toEqual(position)
  await volume.press('ArrowLeft')
  await expect(volume).toHaveValue('79')
  await volume.press('Escape')
  controls.push({ seq: 2, action: 'quiet' })
  await expect(page.getByText('Quiet mode', { exact: true })).toBeVisible()
  await expect(volume).not.toBeVisible()
  expect(
    await page.evaluate(() => window.voiceFixture.microphone?.enabled),
  ).toBe(true)
  controls.push({ seq: 3, action: 'resume' }, { seq: 4, action: 'louder' })
  await expect(page.getByText('Your turn', { exact: true })).toBeVisible()
  await expect(volume).toHaveValue('99')
  controls.push({ seq: 5, action: 'set', percent: 37 })
  await expect(volume).toHaveValue('37')
  await expect(volume).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('timer')).toBeInViewport({ ratio: 1 })
  controls.push({ seq: 6, action: 'end' })
  await expect(page.getByRole('button', { name: 'Start a call' })).toBeEnabled()
  expect(reads.at(-1)?.after).toBe(5)
  expect(actions.map((action) => action.type)).toEqual(['call', 'end'])
  expect(
    await page.evaluate(() => window.voiceFixture.microphone?.readyState),
  ).toBe('ended')
})

test('a late voice control cannot end a new call or alter its volume', async ({
  page,
}) => {
  await mockPeer(page)
  await workspace(page, true, true)
  let release!: () => void
  const paused = new Promise<void>((resolve) => {
    release = resolve
  })
  let reads = 0
  await page.route('**/api/call-controls', async (route) => {
    if (reads++) return route.fulfill({ json: { controls: [] } })
    await paused
    await route.fulfill({
      json: {
        controls: [
          { seq: 1, action: 'quieter' },
          { seq: 2, action: 'end' },
        ],
      },
    })
  })
  const start = async () => {
    await page.getByRole('button', { name: 'Start a call' }).click()
    await page.waitForFunction(() => !!window.voiceFixture.ready)
    await page.evaluate(() => {
      window.voiceFixture.ready?.()
      delete window.voiceFixture.ready
    })
    await expect(page.getByText('Mic on', { exact: true })).toBeVisible()
  }
  await start()
  await expect.poll(() => reads).toBe(1)
  await page.getByRole('button', { name: 'End call' }).click()
  await start()
  const response = page.waitForResponse('**/api/call-controls')
  release()
  await response
  await expect.poll(() => reads).toBeGreaterThan(1)
  await expect(page.getByText('Mic on', { exact: true })).toBeVisible()
  await expect(page.getByRole('slider')).not.toBeVisible()
  await page.getByRole('button', { name: 'End call' }).click()
})

test('intentional silence after a control never prompts the caller to repeat it', async ({
  page,
}) => {
  await page.clock.install()
  await mockPeer(page)
  await workspace(page, true, true)
  const controls: VoiceControl[] = []
  await page.route('**/api/call-controls', (route) =>
    route.fulfill({ json: { controls } }),
  )
  await page.getByRole('button', { name: 'Start a call' }).click()
  await page.waitForFunction(() => !!window.voiceFixture.ready)
  await page.evaluate(() => {
    AnalyserNode.prototype.getFloatTimeDomainData = (buffer) => buffer.fill(0.1)
    window.voiceFixture.ready?.()
  })
  await page.clock.fastForward(250)
  await page.evaluate(() => {
    AnalyserNode.prototype.getFloatTimeDomainData = (buffer) => buffer.fill(0)
  })
  controls.push({ seq: 1, action: 'show' })
  await page.clock.fastForward(1000)
  await expect(page.getByRole('slider', { name: 'Reply volume' })).toBeVisible()
  await page.clock.fastForward(9000)
  await expect(page.getByText(/If you expected a reply/)).toHaveCount(0)
  controls.push({ seq: 2, action: 'quiet' })
  await page.clock.fastForward(1000)
  await expect(page.getByText('Quiet mode', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Mute mic', exact: true }).click()
  await page.getByRole('button', { name: 'Unmute mic' }).click()
  await page.clock.fastForward(9000)
  await expect(page.getByText(/Listening quietly/)).toBeVisible()
  await page.getByRole('button', { name: 'End call' }).click()
})

test('device-only audio volume gives a useful fallback and access loss ends the call', async ({
  page,
}) => {
  await mockPeer(page)
  await workspace(page, true, true)
  await page.evaluate(() => {
    Object.defineProperty(HTMLMediaElement.prototype, 'volume', {
      get: () => 1,
      set: () => {},
    })
  })
  let authorized = true
  await page.route('**/api/call-controls', (route) =>
    authorized
      ? route.fulfill({ json: { controls: [{ seq: 1, action: 'quieter' }] } })
      : route.fulfill({
          status: 403,
          json: { message: 'Project access changed.' },
        }),
  )
  await page.getByRole('button', { name: 'Start a call' }).click()
  await page.waitForFunction(() => !!window.voiceFixture.ready)
  await page.evaluate(() => window.voiceFixture.ready?.())
  await expect(page.getByText('Use device volume')).toBeVisible()
  await expect(page.getByRole('slider')).not.toBeVisible()
  authorized = false
  await expect(page.getByText('Project access changed.')).toBeVisible()
  expect(
    await page.evaluate(() => window.voiceFixture.microphone?.readyState),
  ).toBe('ended')
})

test('blocked playback ends capture and offers chat without making another call', async ({
  page,
}) => {
  await mockPeer(page)
  const { actions } = await workspace(page, true)
  await page.getByRole('button', { name: 'Start a call' }).click()
  await page.waitForFunction(() => !!window.voiceFixture.ready)
  await page.evaluate(() => {
    HTMLMediaElement.prototype.play = async () => {
      throw new DOMException('Playback is blocked', 'NotAllowedError')
    }
    window.voiceFixture.ready?.()
    window.voiceFixture.incomingAudio?.()
  })
  await expect(page.getByText(/Enable audio playback/)).toBeVisible()
  await expect
    .poll(() => actions.map((action) => action.type))
    .toEqual(['call', 'end'])
  expect(
    await page.evaluate(() => window.voiceFixture.microphone?.readyState),
  ).toBe('ended')
  await page.getByRole('button', { name: 'Use chat' }).click()
  await expect(
    page.getByRole('textbox', { name: 'Message your assistant' }),
  ).toBeFocused()
})

test('a weak signal, a missing reply and a device pause have different recovery steps', async ({
  page,
}) => {
  await page.clock.install()
  await mockPeer(page)
  await workspace(page, true)
  await page.getByRole('button', { name: 'Start a call' }).click()
  await page.waitForFunction(() => !!window.voiceFixture.ready)
  const input = (amplitude: number) =>
    page.evaluate((sample) => {
      AnalyserNode.prototype.getFloatTimeDomainData = (buffer) =>
        buffer.fill(sample)
    }, amplitude)
  await input(0.002)
  await page.evaluate(() => window.voiceFixture.ready?.())
  await page.clock.fastForward(6300)
  await expect(page.getByText(/signal is very low/)).toBeVisible()
  await input(0.1)
  await page.clock.fastForward(200)
  await expect(page.getByText(/signal is very low/)).toHaveCount(0)
  await input(0)
  await page.clock.fastForward(8300)
  await expect(page.getByText(/If you expected a reply/)).toBeVisible()
  await page.evaluate(() => {
    Object.defineProperty(window.voiceFixture.microphone!, 'muted', {
      value: true,
    })
  })
  await page.clock.fastForward(200)
  await expect(page.getByText('Mic paused', { exact: true })).toBeVisible()
  await expect(
    page.getByText(/Check your device or system mute setting/),
  ).toBeVisible()
  await page.getByRole('button', { name: 'End call' }).click()
})

test('ending during setup closes a late Realtime answer without enabling audio', async ({
  page,
}) => {
  await mockPeer(page)
  const { actions } = await workspace(page, true)
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  const started = page.waitForRequest('**/api/action')
  await page.route('**/api/action', async (route) => {
    if (route.request().postDataJSON().type === 'call') {
      await pending
    }
    await route.fallback()
  })
  await page.getByRole('button', { name: 'Start a call' }).click()
  await started
  await page.getByRole('button', { name: 'End call' }).click()
  await expect(
    page.getByRole('button', { name: 'Ending call…' }),
  ).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Start a call' })).toHaveCount(
    0,
  )
  release()
  await expect
    .poll(() => actions.map((action) => action.type))
    .toEqual(['call', 'end'])
  expect(
    await page.evaluate(() => window.voiceFixture.microphone?.readyState),
  ).toBe('ended')
  expect(await page.evaluate(() => !!window.voiceFixture.ready)).toBe(false)
  await expect(page.getByRole('button', { name: 'Start a call' })).toBeEnabled()
})

test('an active call explains the hold until the server settles it', async ({
  page,
}) => {
  await mockPeer(page)
  const { state } = await workspace(page, true)
  let settle!: () => void
  const pending = new Promise<void>((resolve) => {
    settle = resolve
  })
  await page.route('**/api/action', async (route) => {
    if (route.request().postDataJSON().type === 'end') {
      await pending
      state.realtime = true
      state.voiceBudgetLow = false
      state.allowanceLow = false
      state.allowance = 'Est. $1.493 left'
    }
    await route.fallback()
  })
  await page.getByRole('button', { name: 'Start a call' }).click()
  await page.waitForFunction(() => !!window.voiceFixture.ready)
  await page.evaluate(() => window.voiceFixture.ready?.())
  state.realtime = false
  state.voiceBudgetLow = true
  state.allowanceLow = true
  state.allowance = 'Est. $0.168 left'
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.getByText(/This call reserves funds/)).toBeVisible()
  await expect(page.getByText(/Your allowance is low/)).toHaveCount(0)
  state.notice = 'Jira access is unavailable.'
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.getByText('Jira access is unavailable.')).toBeVisible()
  state.notice = undefined
  await page.getByRole('button', { name: 'End call' }).click()
  await expect(
    page.getByRole('button', { name: 'Ending call…' }),
  ).toBeDisabled()
  expect(
    await page.evaluate(() => window.voiceFixture.microphone?.readyState),
  ).toBe('ended')
  settle()
  await expect(page.getByText('Est. $1.493 left')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start a call' })).toBeEnabled()
})

test('a change in where Chat processes speech stops capture until another explicit click', async ({
  page,
}) => {
  await localSpeech(page)
  const { state, actions } = await workspace(page)
  await page.getByRole('button', { name: 'Start a call' }).click()
  await expect(page.getByText('Listening', { exact: true })).toBeVisible()
  state.openai = true
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.getByText(/Chat processing changed/)).toBeVisible()
  await page.evaluate(() => window.voiceFixture.speak?.())
  expect(actions).toEqual([])
  expect(await page.evaluate(() => window.voiceFixture.starts)).toBe(1)
  await page.getByRole('button', { name: 'Start a call' }).click()
  await expect(page.getByText('Listening', { exact: true })).toBeVisible()
  await page.evaluate(() => window.voiceFixture.speak?.())
  await expect
    .poll(() => actions)
    .toEqual([
      expect.objectContaining({
        type: 'message',
        source: 'voice',
        useOpenAI: true,
      }),
    ])
})

test('the host can block microphone access before a device or paid call starts', async ({
  page,
}) => {
  await mockPeer(page)
  await page.route('**/', async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'Permissions-Policy': 'microphone=()' },
    })
  })
  const { actions } = await workspace(page, true)
  await page.getByRole('button', { name: 'Start a call' }).click()
  await expect(page.getByText(/page blocks microphone access/)).toBeVisible()
  expect(
    await page.evaluate(() => window.voiceFixture.microphone),
  ).toBeUndefined()
  expect(actions).toEqual([])
})

test('silence, mute and low time have separate guidance without moving End call', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 580 })
  await page.clock.install()
  await mockPeer(page)
  await workspace(page, true)
  const click = (name: string) =>
    page.getByRole('button', { name, exact: true }).click()
  await click('Start a call')
  await page.waitForFunction(() => !!window.voiceFixture.ready)
  await page.evaluate(() => window.voiceFixture.ready?.())
  const end = page.getByRole('button', { name: 'End call' })
  await page.clock.fastForward(6200)
  await expect(page.getByText(/No microphone signal/)).toBeVisible()
  await expect(end).toBeInViewport({ ratio: 1 })
  const position = await end.boundingBox()
  await click('Mute mic')
  await expect(page.getByText(/No microphone signal/)).toHaveCount(0)
  await expect(page.getByText('Mic muted', { exact: true })).toBeVisible()
  expect(await end.boundingBox()).toEqual(position)
  await page.clock.fastForward(45000)
  await expect(page.getByText(/call limit is close/)).toBeVisible()
  await click('Unmute mic')
  await expect(page.getByText(/call limit is close/)).toBeVisible()
  await click('End call')
  await expect(page.getByRole('timer')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Start a call' })).toBeVisible()
})

test('microphone mute does not discard an on-device reply already on its way', async ({
  page,
}) => {
  await localSpeech(page)
  await workspace(page)
  let release!: () => void
  const waiting = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/action', async (route) => {
    await waiting
    await route.fallback()
  })
  await page.getByRole('button', { name: 'Start a call' }).click()
  await expect(page.getByText('Listening', { exact: true })).toBeVisible()
  await page.evaluate(() => window.voiceFixture.speak?.())
  await expect(page.getByText('Mic paused', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Mute mic' }).click()
  release()
  await expect
    .poll(() => page.evaluate(() => window.voiceFixture.playback))
    .toEqual(['Your next step is to check the build.'])
  await expect(page.getByText('Mic muted', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => window.voiceFixture.starts)).toBe(1)
  await page.getByRole('button', { name: 'End call' }).click()
})

test('Realtime opens with the chat language and carries an in-call switch back to chat', async ({
  page,
}) => {
  await mockPeer(page)
  const { state } = await workspace(page, true)
  const received: Action[] = []
  await page.route('**/api/action', async (route) => {
    const action = route.request().postDataJSON() as Action
    received.push(action)
    const call =
      action.type === 'call'
        ? { id: 'private-call', sdp: 'mock-answer', seconds: 60 }
        : undefined
    const switched = action.type === 'end' || received.length > 3
    await route.fulfill({
      json: {
        state,
        call,
        language: { language: switched ? 'uk' : 'ru' },
        reply: switched ? 'Добре.' : 'Хорошо.',
      },
    })
  })
  const send = async (text: string) => {
    await page.getByLabel('Message your assistant').fill(text)
    await page.getByRole('button', { name: 'Send message' }).click()
  }
  await send('Давай на русском.')
  await expect(page.getByText('Хорошо.')).toBeVisible()
  await page.getByRole('button', { name: 'Start a call' }).click()
  await page.waitForFunction(() => !!window.voiceFixture.ready)
  await page.evaluate(() => window.voiceFixture.ready?.())
  expect(received[1]).toMatchObject({ type: 'call', language: 'ru' })
  await page.getByRole('button', { name: 'End call' }).click()
  await expect(page.getByRole('button', { name: 'Start a call' })).toBeEnabled()
  await send('Okay.')
  await expect(page.getByText('Добре.')).toBeVisible()
  expect(received[3]).toMatchObject({
    type: 'message',
    language: { language: 'uk' },
  })
})

test('call entry, attachments and microphone controls fit compact workspaces', async ({
  page,
}) => {
  await mockPeer(page)
  const { actions } = await workspace(page, true)
  const start = page.getByRole('button', { name: 'Start a call' })
  const message = page.getByLabel('Message your assistant')
  const attach = page.getByRole('button', { name: 'Attach file' })
  await expect(start).toHaveAccessibleDescription(/Audio goes to OpenAI.*Workspace pays/)
  await expect(page.getByRole('button', { name: 'Plan my day' })).toHaveCount(0)
  for (const [width, height] of [[320, 568], [800, 550], [800, 360]]) {
    await page.setViewportSize({ width, height })
    for (const control of [start, message, attach]) {
      await expect(control).toBeInViewport({ ratio: 1 })
    }
  }
  expect(actions).toEqual([])
  expect(await page.evaluate(() => window.voiceFixture.microphone)).toBeUndefined()
  await start.click()
  await page.waitForFunction(() => !!window.voiceFixture.ready)
  await page.evaluate(() => window.voiceFixture.ready?.())
  await expect(page.getByText('Mic on', { exact: true })).toBeVisible()
  for (const [width, height] of [[800, 360], [800, 550], [320, 568]]) {
    await page.setViewportSize({ width, height })
    await expect(message).toBeInViewport({ ratio: 1 })
    await expect(attach).toBeInViewport({ ratio: 1 })
    for (const name of ['Reply volume', 'Mute mic', 'End call']) {
      await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 })
    }
  }
  await page.getByRole('button', { name: 'End call' }).click()
  await expect(start).toBeEnabled()
  expect(actions.map((action) => action.type)).toEqual(['call', 'end'])
})
