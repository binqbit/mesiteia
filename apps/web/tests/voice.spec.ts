import { test, expect, type Page } from '@playwright/test'
import type { Action, State } from '../../../libs/common/contract'

type Fixture = {
  starts: number
  playback: string[]
  speak?: () => void
  microphone?: MediaStreamTrack
  ready?: () => void
}

declare global {
  interface Window {
    voiceFixture: Fixture
  }
}

// Isolate these tests from credentials, real microphones and every API request.
async function workspace(page: Page, realtime = false) {
  const actions: Action[] = []
  const state: State = {
    project: 'Demo',
    mode: 'TEST',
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
    if (request.method() === 'GET') return route.fulfill({ json: { state } })
    const action = request.postDataJSON() as Action
    actions.push(action)
    const call =
      action.type === 'call'
        ? { id: 'private-call', sdp: 'mock-answer', seconds: 60 }
        : undefined
    return route.fulfill({
      json: { state, call, reply: 'Your next step is to check the build.' },
    })
  })
  await page.goto('/')
  return actions
}

async function localSpeech(page: Page, available = true) {
  await page.addInitScript((installed) => {
    const fixture: Fixture = { starts: 0, playback: [] }
    window.voiceFixture = fixture
    class LocalSpeech {
      private local = false
      get processLocally() {
        return this.local
      }
      set processLocally(value: boolean) {
        this.local = value
      }
      static async available(options: { processLocally: boolean }) {
        if (!options.processLocally)
          throw new Error('Online recognition is forbidden')
        return installed ? 'available' : 'downloadable'
      }
      onstart!: () => void
      onresult!: (event: unknown) => void
      start() {
        if (!this.local) throw new Error('Online recognition is forbidden')
        fixture.starts++
        fixture.speak = () =>
          this.onresult({
            results: [{ isFinal: true, 0: { transcript: 'Check the build.' } }],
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
            { lang: 'en-US', localService: true },
          ]
        },
        speak(output: SpeechSynthesisUtterance) {
          if (!output.voice?.localService)
            throw new Error('Online playback is forbidden')
          fixture.playback.push(output.text)
          queueMicrotask(() =>
            output.onend?.(new Event('end') as SpeechSynthesisEvent),
          )
        },
        cancel() {},
      },
    })
  }, available)
}

test('local speech needs consent, uses Chat and ignores late results after mute or end', async ({
  page,
}) => {
  await localSpeech(page)
  const actions = await workspace(page)
  await page.getByRole('button', { name: 'Start a call' }).click()
  expect(await page.evaluate(() => window.voiceFixture.starts)).toBe(0)
  await page.getByRole('button', { name: 'Use microphone' }).click()
  await expect(page.getByText('Listening', { exact: true })).toBeVisible()
  await page.evaluate(() => window.voiceFixture.speak?.())
  await expect
    .poll(() => page.evaluate(() => window.voiceFixture.starts))
    .toBe(2)
  expect(await page.evaluate(() => window.voiceFixture.playback)).toEqual([
    'Your next step is to check the build.',
  ])
  await page.getByRole('button', { name: 'Mute', exact: true }).click()
  await page.evaluate(() => window.voiceFixture.speak?.())
  await page.getByRole('button', { name: 'Unmute' }).click()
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
      text: 'Check the build.',
    }),
  ])
})

test('a missing device pack never starts recognition and chat remains usable', async ({
  page,
}) => {
  await localSpeech(page, false)
  const actions = await workspace(page)
  await page.getByRole('button', { name: 'Voice setup' }).click()
  await expect(
    page.getByRole('button', { name: 'Start a call' }),
  ).toBeDisabled()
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

async function mockPeer(page: Page) {
  await page.addInitScript(() => {
    const fixture: Fixture = { starts: 0, playback: [] }
    window.voiceFixture = fixture
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: async () => {
          const synthetic = new AudioContext().createMediaStreamDestination()
            .stream
          fixture.microphone = synthetic.getAudioTracks()[0]
          return synthetic
        },
      },
    })
    class Peer {
      connectionState = 'new'
      onconnectionstatechange!: () => void
      addTrack() {}
      async createOffer() {
        return { type: 'offer', sdp: 'mock-offer' }
      }
      async setLocalDescription() {}
      async setRemoteDescription(answer: RTCSessionDescriptionInit) {
        if (answer.sdp !== 'mock-answer') throw new Error('Unexpected answer')
        fixture.ready = () => {
          this.connectionState = 'connected'
          this.onconnectionstatechange()
        }
      }
      close() {
        this.connectionState = 'closed'
      }
    }
    Object.defineProperty(window, 'RTCPeerConnection', { value: Peer })
  })
}

test('Realtime keeps the microphone gated until connection and stops it on end', async ({
  page,
}) => {
  await mockPeer(page)
  const actions = await workspace(page, true)
  await page.getByRole('button', { name: 'Start a call' }).click()
  await expect(page.getByRole('dialog')).toContainText('OpenAI')
  expect(
    await page.evaluate(() => window.voiceFixture.microphone),
  ).toBeUndefined()
  await page.getByRole('button', { name: 'Use microphone' }).click()
  await page.waitForFunction(() => !!window.voiceFixture.ready)
  const enabled = () =>
    page.evaluate(() => window.voiceFixture.microphone?.enabled)
  expect(await enabled()).toBe(false)
  await page.evaluate(() => window.voiceFixture.ready?.())
  expect(await enabled()).toBe(true)
  await page.getByRole('button', { name: 'Mute', exact: true }).click()
  expect(await enabled()).toBe(false)
  await page.getByRole('button', { name: 'Unmute' }).click()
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

test('ending during setup closes a late Realtime answer without enabling audio', async ({
  page,
}) => {
  await mockPeer(page)
  const actions = await workspace(page, true)
  const pending = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  await page.route('**/api/action', async (route) => {
    if (route.request().postDataJSON().type === 'call') {
      started.resolve()
      await pending.promise
    }
    await route.fallback()
  })
  await page.getByRole('button', { name: 'Start a call' }).click()
  await page.getByRole('button', { name: 'Use microphone' }).click()
  await started.promise
  await page.getByRole('button', { name: 'End call' }).click()
  pending.resolve()
  await expect
    .poll(() => actions.map((action) => action.type))
    .toEqual(['call', 'end'])
  expect(
    await page.evaluate(() => window.voiceFixture.microphone?.readyState),
  ).toBe('ended')
  expect(await page.evaluate(() => !!window.voiceFixture.ready)).toBe(false)
})
