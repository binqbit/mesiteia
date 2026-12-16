import type { Role } from './contract'

/** A private preview of the approved update and possible questions. */
export interface Preparation {
  facts: string[]
  questions: string[]
}

export interface MeetingTurn {
  role: Role
  text: string
  // Reports saved before the phased discussion have no phase.
  phase?: 'update' | 'clarify' | 'sync' | 'handoff'
}

/** Each open question belongs to the person whose input is still needed. */
export interface MeetingSummary {
  updates: { role: Role; facts: string[] }[]
  openQuestions: { role: Role; question: string }[]
  coordination: string[]
}
