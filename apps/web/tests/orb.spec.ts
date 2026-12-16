import { expect, test } from '@playwright/test'
import { advance, startMotion } from '../src/orb-motion'

test('voice energy and timbre change motion without resetting phase on pauses or interruptions', () => {
  const quiet = startMotion(),
    loud = startMotion(),
    bright = startMotion()
  const frame = (input: number, output = 0, inputBrightness = 0) => ({
    input,
    output,
    inputBrightness,
    outputBrightness: 0,
  })
  for (let i = 0; i < 30; i++) {
    advance(quiet, 1 / 60, frame(0.2), false)
    advance(loud, 1 / 60, frame(0.9), false)
    advance(bright, 1 / 60, frame(0.9, 0, 1), false)
  }
  expect(loud.lift).toBeGreaterThan(quiet.lift)
  expect(bright.phase).toBeGreaterThan(loud.phase)
  const phase = loud.phase
  advance(loud, 1 / 60, frame(0, 1), true)
  expect(loud.input).toBeGreaterThan(0.8)
  expect(loud.output).toBeGreaterThan(0)
  expect(loud.phase - phase).toBeLessThan(0.05)
  advance(loud, 30, frame(0), false)
  expect(loud.phase - phase).toBeLessThan(0.2)
  for (let i = 0; i < 180; i++) advance(loud, 1 / 60, frame(0), false)
  expect(loud.pulse).toBeLessThan(0.01)
  expect(loud.phase).toBeGreaterThan(phase)
})

test('the orb follows a live change in reduced motion without remounting', async ({
  page,
}) => {
  await page.goto('/')
  const canvas = page.locator('.orb canvas')
  await expect(canvas).toBeVisible()
  const sample = () =>
    canvas.evaluate((el: HTMLCanvasElement) =>
      el
        .getContext('2d')!
        .getImageData(0, 0, 480, 480)
        .data.reduce((sum, value) => sum + value, 0),
    )
  await expect.poll(sample).toBeGreaterThan(0)
  const idle = await sample()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect.poll(sample).not.toEqual(idle)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(sample).toEqual(idle)
})
