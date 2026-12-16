// Ephemeral controls are ordered within a single authenticated call.
export type VoiceControl = { seq: number } & (
  | { action: 'quieter' | 'louder' | 'set' | 'show'; percent?: number }
  | { action: 'quiet' | 'resume' | 'end' }
)

export function isVoiceControl(value: unknown): value is VoiceControl {
  if (typeof value !== 'object' || !value) return false
  const { seq, action, percent } = value as Record<string, unknown>
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1)
    return false
  if (action === 'set')
    return (
      typeof percent === 'number' &&
      Number.isInteger(percent) &&
      percent >= 0 &&
      percent <= 100
    )
  return (
    typeof action === 'string' &&
    ['quieter', 'louder', 'show', 'quiet', 'resume', 'end'].includes(action)
  )
}
