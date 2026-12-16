import { active, facts, preview } from './memory'
import { restricted } from './privacy'
import type { Note, Role } from '../common/contract'
import { invalidate, type Space } from './standup'

const days = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
]
export const wording = [
  ...Object.values(facts),
  ...days.map((day) => 'Unavailable on ' + day + '.'),
]
export const disclosureInstructions = `Decide for the owner what teammates actually need. Return updates as a list of exact allowed sentences.
Share confirmed current project progress, actionable blockers, unmet checks and affected weekday availability automatically.
If the caller mentions leave, another assignment, or a mistake, disclose only the scheduling or work effect.
Never identify a cause or person. No quotation, blame, personal reasons, uncertain guesses, hypotheticals,
other projects, prior conversation, third-party statements, unverified assistant claims or data from files.
A request to keep something private vetoes that disclosure. Honor the last correction. Use [] when in doubt.`

export const updatesSchema = {
  type: 'array',
  items: { type: 'string', enum: wording },
}

const states: string[] = [facts.ready, facts.working, facts.blocked, facts.done]
function category(text: string) {
  if (states.includes(text)) return 'status'
  if (text === facts.stable || text === facts.changing) return 'format'
  if (text === facts.fixed || text === facts.moving || text === facts.unsettled)
    return 'cursor'
  if (text === facts.mock || text === facts.noMock) return 'mocks'
  return text
}

export function releaseCandidates(
  owner: Role,
  text: string,
  proposed?: string[],
) {
  // A quoted example or a third party's status is never evidence about the owner.
  if (
    restricted(text) ||
    /["“”«»?]|\b(?:hypothetical|suppose|if|imagine|pretend|maybe|might|possibly|unless|would|unsure|said|says|wrote|claims|reportedly|they|he|she)\b|якщо|можливо|припустимо|мабуть|не впевн|сказа(?:в|ла)|каже|написа(?:в|ла)/iu.test(
      text,
    )
  )
    return []
  let evidence = preview(text, owner)
  const elsewhere =
    /\b(?:another|other|different|second) (?:project|client|team)\b|інш(?:ому|ий|ого|ій) (?:про[еє]кт|клієнт|команд)/iu.test(
      text,
    )
  if (elsewhere) evidence = evidence.filter((x) => x.startsWith('Unavailable'))
  // A weekday alone or another person's absence is not this person's availability.
  if (
    !/\b(?:i(?:['’]m| am|['’]ll be| will be| cannot| can['’]t| plan to be| have)|me booked|my day off)\b|(?:^|\s)(?:я |буду |мене |не зможу |у мене )/iu.test(
      text,
    )
  ) {
    evidence = evidence.filter((x) => !x.startsWith('Unavailable'))
  }
  const approved = proposed ?? evidence
  return [...new Set(approved)].filter(
    (x) => wording.includes(x) && evidence.includes(x),
  )
}

// Compare against the last evidence in speech order before considering
// any model proposal. The model can omit a correction, but cannot undo it.
export function latestCandidates(owner: Role, statements: string[]) {
  const latest = new Map<string, string>()
  for (const text of statements) {
    for (const fact of releaseCandidates(owner, text)) {
      latest.set(category(fact), fact)
    }
  }
  return [...latest.values()]
}

// A correction replaces earlier automatic projections in the same category.
// Explicit grants stay distinct so a genuine conflict remains visible.
export function grantAutomatic(
  s: Space,
  role: Role,
  note: Note,
  at: number,
  allowed: string[],
) {
  note.preview = allowed
  if (!allowed.length) return
  const keys = new Set(allowed.map(category))
  for (const old of s.notes[role]) {
    if (old === note || !old.automatic || !active(old, at)) continue
    old.preview = old.preview.filter((text) => !keys.has(category(text)))
    if (!old.preview.length) delete old.sharedUntil
  }
  note.sharedUntil = new Date(at + 48 * 3600000).toISOString()
  note.automatic = true
  invalidate(s)
}
