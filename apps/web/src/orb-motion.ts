import type { VoiceLevels } from './voice/session'

export function startMotion() {
  return { phase: 0, lift: 0, input: 0, output: 0, brightness: 0, pulse: 0 }
}

export type Motion = ReturnType<typeof startMotion>

// Time constants are in seconds. The envelope follows syllables, while lift
// and flow take longer to settle so a pause never snaps the surface back.
export function advance(
  motion: Motion,
  elapsed: number,
  levels: VoiceLevels | null | undefined,
  speaking: boolean,
) {
  const dt = Math.min(0.05, Math.max(0, elapsed))
  const ease = (now: number, target: number, attack: number, decay: number) =>
    now + (target - now) * -Math.expm1(-dt / (target > now ? attack : decay))
  const input = levels?.input ?? 0
  const output = levels?.output ?? (speaking ? 0.52 : 0)
  const brightness = Math.max(
    input * (levels?.inputBrightness ?? 0),
    output * (levels?.outputBrightness ?? 0),
  )
  motion.input = ease(motion.input, input, 0.09, 0.42)
  motion.output = ease(motion.output, output, 0.08, 0.46)
  motion.brightness = ease(motion.brightness, brightness, 0.14, 0.4)
  const intensity = Math.max(motion.input, motion.output)
  motion.pulse = ease(motion.pulse, intensity, 0.06, 0.14)
  motion.lift = ease(motion.lift, intensity, 0.32, 0.62)
  motion.phase += dt * (0.52 + 1.55 * motion.lift + 0.55 * motion.brightness)
}
