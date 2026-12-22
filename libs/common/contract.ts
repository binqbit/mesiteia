import type { LanguageState } from './language'
import type { PersonalContext } from './context'
import type { ColleagueRequest, Exchange } from './colleagues'
import type { MeetingSummary, MeetingTurn, Preparation } from './meeting'
import type { Conversation, ConversationPreview } from './archive'
import type { VoiceTask } from './tasks'

// Shared wire types. Dates are UTC ISO strings. Identity is never an action parameter in LIVE.
export type Role = 'maya' | 'sam' | `member-${number}`
export interface Issue {
  key: string
  kind: 'search' | 'adapter' | 'filters' | 'shortcut'
  summary: string
  status: string
  url?: string
}
export interface Note {
  id: string
  text: string
  updatedAt: string
  source: 'chat' | 'voice' | 'manual'
  // The only statements that can leave this owner's memory. No raw text is forwarded.
  preview: string[]
  sharedUntil?: string
  sharedRevision?: number
  automatic?: boolean
  projectOnly?: true
}
export type Standup = { id: string; createdAt: string } & (
  | {
      status: 'pending' | 'outdated'
      validUntil?: never
      recap?: never
      discussion?: never
      meeting?: never
      plan?: never
    }
  | {
      status: 'ready'
      validUntil: string
      recap: string
      discussion: MeetingTurn[]
      meeting?: MeetingSummary
      plan: {
        id: string
        title: string
        steps: string[]
        decision: 'proposed' | 'accepted' | 'declined'
      }
    }
)
export interface State {
  mode: 'DEMO' | 'TEST' | 'LIVE'
  role: Role
  // Only the verified roster is present. A private Jira session has one entry.
  names: { maya: string; [role: string]: string }
  privateOnly?: true
  project: string
  issues: Issue[]
  notes: Note[]
  standups: Standup[] // newest first
  check: 'pending' | 'wrong-build' | 'passed' // simulated only
  timeZone?: string
  nextRun?: string
  scheduled: boolean // owner opts into daily standup
  partnerScheduled: boolean
  openai: boolean
  allowance?: string
  allowanceLow?: boolean
  realtime: boolean
  voiceBudgetLow?: boolean
  tasks?: VoiceTask[]
  history?: ConversationPreview[]
  notice?: string
  context?: PersonalContext
  exchanges?: Exchange[]
  preparation?: Preparation
}
export type Action =
  | {
      type: 'message'
      useOpenAI?: boolean
      language?: LanguageState
      previous?: {
        question: string
        answer: string
        context: string
        topic?: string
      }
      text: string
      excerpt?: string
      source?: 'chat' | 'voice'
    }
  | { type: 'save'; text: string; id?: string }
  | { type: 'forget'; id: string }
  | { type: 'share'; id: string; hours: 1 | 8 | 24 }
  | { type: 'withdraw'; id: string }
  | { type: 'standup' }
  | {
      type: 'decision'
      id: string
      planId: string
      decision: 'accepted' | 'declined'
    }
  | { type: 'schedule'; enabled: boolean }
  | { type: 'timeZone'; timeZone: string }
  | { type: 'switch'; role: Role }
  | { type: 'reset' }
  | { type: 'check'; check: State['check'] }
  | { type: 'call'; sdp: string; language?: string }
  | { type: 'end'; id: string }
  | { type: 'cancelTask'; id: string; version: number }
  | { type: 'forgetTask'; id: string; version: number }
  | { type: 'history'; before: string }
  | { type: 'readConversation'; id: string }
  | { type: 'deleteConversation'; id: string }
  | { type: 'colleague'; request: ColleagueRequest }
  | { type: 'forgetPersonal'; id: string }
  | { type: 'forgetChat'; id: string }
  | { type: 'context'; day: string }

export interface Result {
  state: State
  context?: PersonalContext
  reply?: string
  language?: LanguageState
  spokenLanguage?: string
  exchangeId?: string
  // Transient follow-up data. Never written to the notebook.
  continuation?: string
  topic?: string
  languageChangedOnly?: true
  noteId?: string
  history?: ConversationPreview[]
  conversation?: Conversation
  call?: { id: string; sdp: string; seconds: number; controls?: true }
}
// GET /api/state and POST /api/action both return Result, errors {message:string}.
// Send Action with a unique requestId (crypto.randomUUID()) in the same JSON object on POST.
// Local requests must include header X-Mesiteia: 1. Keep the local session cookie.
// In Forge use invoke('api', {method, path, body?}). Poll state while standup is pending.
