import { networkInterfaces } from 'node:os'
import { expect, test } from '@playwright/test'
import type { Action, State } from '../../../libs/common/contract'
import { measureSignal } from '../src/voice/signals'

test.use({
  serviceWorkers: 'block',
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: [
      '--mute-audio',
      '--allow-loopback-in-peer-connection',
      '--disable-features=WebRtcHideLocalIpsWithMdns',
    ],
  },
})

declare global {
  interface Window {
    loopback: {
      mic: MediaStreamTrack
      answer(offer: string): Promise<string>
      speak(enabled: boolean): void
      volume(): number | undefined
      peak(): number
      close(): Promise<void>
    }
  }
}

// Only the application attaches a playback element. Playing the stream in
// this fixture would hide a Chromium failure where RTP flows but PCM is silent.
function installLoopback() {
  let output: HTMLMediaElement | undefined
  const play = HTMLMediaElement.prototype.play
  HTMLMediaElement.prototype.play = function () {
    output = this
    return play.call(this)
  }

  Object.defineProperty(navigator, 'mediaDevices', {
    value: {
      async getUserMedia() {
        const context = new AudioContext()
        await context.resume()
        function signal(frequency: number, volume: number) {
          const tone = context.createOscillator()
          const gain = context.createGain()
          const destination = context.createMediaStreamDestination()
          tone.frequency.value = frequency
          gain.gain.value = volume
          tone.connect(gain).connect(destination)
          tone.start()
          return { stream: destination.stream, gain: gain.gain }
        }
        const input = signal(440, 0.25)
        const reply = signal(580, 0)
        const peer = new RTCPeerConnection({ iceServers: [] })
        const analyser = context.createAnalyser()
        const samples = new Float32Array(analyser.fftSize)
        let attached = false
        window.loopback = {
          mic: input.stream.getAudioTracks()[0],
          async answer(sdp) {
            await peer.setRemoteDescription({ type: 'offer', sdp })
            peer.addTrack(reply.stream.getAudioTracks()[0], reply.stream)
            await peer.setLocalDescription(await peer.createAnswer())
            if (peer.iceGatheringState !== 'complete') {
              await new Promise<void>((resolve) => {
                peer.onicegatheringstatechange = () => {
                  if (peer.iceGatheringState === 'complete') resolve()
                }
              })
            }
            return peer.localDescription!.sdp
          },
          speak(enabled) {
            reply.gain.value = enabled ? 0.25 : 0
          },
          volume: () => output?.volume,
          peak() {
            if (
              output?.paused ||
              output?.muted ||
              output?.volume === 0 ||
              !(output?.srcObject instanceof MediaStream)
            )
              return 0
            if (!attached) {
              context.createMediaStreamSource(output.srcObject).connect(analyser)
              attached = true
            }
            analyser.getFloatTimeDomainData(samples)
            return Math.max(...samples)
          },
          async close() {
            peer.close()
            await context.close()
          },
        }
        return input.stream
      },
    },
  })
}

test('voice motion separates loudness from spectral brightness across sample rates', () => {
  function tone(hz: number, amplitude: number, sampleRate = 48000) {
    const samples = new Float32Array(2048)
    for (let i = 0; i < samples.length; i++)
      samples[i] = amplitude * Math.sin((2 * Math.PI * hz * i) / sampleRate)
    return measureSignal(samples, sampleRate)
  }
  expect(tone(440, 0)).toEqual({ level: 0, brightness: 0 })
  expect(tone(70, 0.0001)).toEqual({ level: 0, brightness: 0 })
  const low = tone(250, 0.04)
  const bright = tone(3000, 0.04)
  const strong = tone(3000, 0.15)
  expect(bright.level).toBeCloseTo(low.level, 2)
  expect(bright.brightness).toBeGreaterThan(low.brightness + 0.5)
  expect(strong.level).toBeGreaterThan(bright.level)
  expect(strong.brightness).toBeCloseTo(bright.brightness, 2)
  expect(tone(3000, 0.15, 44100).brightness).toBeCloseTo(strong.brightness, 2)
  expect(tone(5000, 1)).toEqual({ level: 1, brightness: 1 })
})

test('real WebRTC audio reaches the player before and during microphone mute', async ({
  page,
  baseURL,
}) => {
  const site = new URL(baseURL!)
  expect(['127.0.0.1', 'localhost', '[::1]']).toContain(site.hostname)
  const hosts = Object.values(networkInterfaces()).flatMap(
    (interfaces) => interfaces?.map((item) => item.address) ?? [],
  )
  const state: State = {
    mode: 'TEST',
    role: 'maya',
    project: 'Alder',
    names: { maya: 'Maya', sam: 'Sam' },
    notes: [],
    issues: [],
    standups: [],
    scheduled: false,
    partnerScheduled: false,
    check: 'pending',
    openai: false,
    realtime: true,
  }
  const actions: string[] = []
  await page.addInitScript(installLoopback)
  await page.routeWebSocket('**/*', (socket) => socket.close())
  await page.route('**/*', async (route) => {
    const request = route.request()
    const { origin, pathname } = new URL(request.url())
    if (origin !== site.origin) return route.abort()
    if (!pathname.startsWith('/api/')) return route.continue()
    if (pathname === '/api/session') return route.fulfill({ json: { workspace: 'alder' } })
    if (pathname === '/api/state') return route.fulfill({ json: { state } })
    if (pathname !== '/api/action') return route.abort()
    const action: Action = request.postDataJSON()
    actions.push(action.type)
    if (action.type === 'end') return route.fulfill({ json: { state } })
    if (action.type !== 'call') return route.abort()
    const answer = await page.evaluate((sdp) => window.loopback.answer(sdp), action.sdp)
    // Advertise only host candidates assigned to this machine.
    const sdp = answer
      .split('\r\n')
      .filter((line) => !line.startsWith('a=candidate:') || hosts.includes(line.split(' ')[4]))
      .join('\r\n')
    expect(sdp).toMatch(/^a=candidate:/m)
    return route.fulfill({ json: { state, call: { id: 'loopback', sdp, seconds: 60 } } })
  })

  await page.goto('/#/workspace')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const meter = page.getByRole('meter', { name: 'Microphone level' })
  const level = () => meter.evaluate((element: HTMLMeterElement) => element.value)
  const peak = () => page.evaluate(() => window.loopback.peak())
  const speaking = page.getByText('Mesiteia is speaking', { exact: true })
  const volume = page.getByRole('slider', { name: 'Reply volume' })
  const trigger = page.getByRole('button', { name: 'Reply volume' })
  await expect(trigger).toHaveCount(0)
  await click('Start a call')
  await expect.poll(level).toBeGreaterThan(0)
  await expect(speaking).not.toBeVisible()

  await page.evaluate(() => window.loopback.speak(true))
  await expect.poll(peak).toBeGreaterThan(0.05)
  await expect(speaking).toBeVisible()
  await expect(volume).not.toBeVisible()
  await trigger.click()
  await volume.press('Home')
  await expect(page.getByText('Replies muted')).toBeVisible()
  await expect.poll(peak).toBe(0)
  expect(await page.evaluate(() => window.loopback.volume())).toBe(0)
  expect(await level()).toBeGreaterThan(0)
  await volume.press('PageUp')
  await expect(volume).toHaveValue('10')
  expect(await page.evaluate(() => window.loopback.volume())).toBeCloseTo(0.1)
  await expect.poll(peak).toBeGreaterThan(0.05)
  await volume.press('Escape')
  await expect(volume).not.toBeVisible()
  await expect(trigger).toBeFocused()
  await click('Mute mic')
  await expect.poll(level).toBe(0)
  expect(await page.evaluate(() => window.loopback.mic.enabled)).toBe(false)

  // Stop and restart the reply while muted to rule out a stale status.
  await page.evaluate(() => window.loopback.speak(false))
  await expect.poll(peak).toBeLessThan(0.01)
  await expect(speaking).not.toBeVisible()
  await page.evaluate(() => window.loopback.speak(true))
  await expect.poll(peak).toBeGreaterThan(0.05)
  await expect(speaking).toBeVisible()
  expect(await level()).toBe(0)
  await click('Unmute mic')
  await expect.poll(level).toBeGreaterThan(0)
  expect(await page.evaluate(() => window.loopback.mic.enabled)).toBe(true)
  await click('End call')
  await expect(trigger).toHaveCount(0)
  await expect.poll(() => actions).toEqual(['call', 'end'])
  expect(await page.evaluate(() => window.loopback.mic.readyState)).toBe('ended')
  expect(await peak()).toBe(0)
  await page.evaluate(() => window.loopback.close())
})
