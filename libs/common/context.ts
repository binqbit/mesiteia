// Dates are ISO calendar days in the workspace time zone. Both ends are inclusive.
export interface Period {
  start: string
  end: string
  closed: boolean
  summary: string
  count: number
}

export interface PersonalContext {
  timeZone: string
  today: Period
  yesterday: Period
  week: Period
  month: Period
  previousMonth: Period
  longTerm: string[]
  chat: { id: string; at: string; summary: string }[]
  briefing?: string[]
  briefingUntil?: string
}
