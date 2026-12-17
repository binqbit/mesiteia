import type { Note, Role } from '../common/contract'
import { facts } from './memory'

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

// A project brief contains no note identifiers, text, model output or provenance.
// Keep independent deadlines so a thread can use exactly the evidence it needs.
export type ProjectFacts = Partial<
  Record<Role, { text: string; until: number }[]>
>

// Run at the disclosure boundary, never in response to a colleague's question.
export function publishFacts(notes: Record<Role, Note[]>): ProjectFacts {
  const result: ProjectFacts = {}
  for (const role of Object.keys(notes) as Role[]) {
    const grants = new Map<string, number>()
    for (const { preview, sharedUntil } of notes[role]) {
      const until = sharedUntil && Date.parse(sharedUntil)
      if (!until || !Number.isFinite(until)) continue
      for (const text of preview) {
        if (wording.includes(text))
          grants.set(text, Math.max(until, grants.get(text) ?? 0))
      }
    }
    result[role] = [...grants].map(([text, until]) => ({ text, until }))
  }
  return result
}

export function approvedFor(project: ProjectFacts, role: Role, at: number) {
  return (project[role] ?? []).filter((grant) => grant.until > at)
}
