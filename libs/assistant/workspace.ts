import type { Action, Note, Result, State } from '../common/contract'
import { active, createNote, ownNotes, recall } from './memory'
import {
  authorized,
  begin,
  invalidate,
  nextStandup,
  other,
  readMeeting,
  type Space,
  type Viewer,
} from './standup'

export class Refusal extends Error {}
export function view(s: Space, v: Viewer, at: number): State {
  const linked = authorized(v)
  return {
    ...v,
    project:
      v.mode === 'LIVE' ? (v.issues[0]?.key.split('-')[0] ?? 'Jira') : 'Alder',
    notes: ownNotes(s.notes[v.role], at),
    standups: linked ? s.meetings.map((m) => readMeeting(m, s, v, at)) : [],
    check: s.check,
    scheduled: s.scheduled[v.role],
    partnerScheduled: linked && s.scheduled[other(v.role)],
    realtime: false,
    openai: false,
    notice: linked
      ? undefined
      : 'Jira access is unavailable. Your private notebook and withdrawal controls still work.',
  }
}

type Change = Partial<Pick<Result, 'noteId' | 'reply'>> & { job?: string }
function requireAccess(v: Viewer) {
  if (!authorized(v))
    throw new Refusal('Check access to both Jira issues before continuing.')
}
function find(s: Space, v: Viewer, id: string) {
  const note = s.notes[v.role].find((n) => n.id === id)
  if (!note)
    throw new Refusal('This note is unavailable. Refresh your notebook.')
  return note
}
export function save(
  s: Space,
  v: Viewer,
  at: number,
  text: string,
  source: Note['source'],
  id?: string,
) {
  if (id) remove(s, v, id, at)
  const notes = s.notes[v.role]
  if (notes.length >= 500)
    throw new Refusal(
      'Your notebook has reached 500 notes. Remove a note before adding another.',
    )
  const note = createNote(text, v.role, at, source)
  notes.unshift(note)
  return note
}
function remove(s: Space, v: Viewer, id: string, at: number) {
  const note = find(s, v, id)
  if (active(note, at)) invalidate(s)
  s.notes[v.role] = s.notes[v.role].filter((n) => n.id !== id)
}

export function control(s: Space, v: Viewer, a: Action, at: number): Change {
  switch (a.type) {
    case 'save':
      return { noteId: save(s, v, at, a.text, 'manual', a.id).id }
    case 'forget':
      remove(s, v, a.id, at)
      break
    case 'withdraw': {
      const n = find(s, v, a.id)
      if (active(n, at)) invalidate(s)
      delete n.sharedUntil
      break
    }
    case 'share': {
      requireAccess(v)
      const n = find(s, v, a.id)
      if (!n.preview.length)
        throw new Refusal('There is no approved project wording in this note.')
      invalidate(s)
      n.sharedUntil = new Date(at + a.hours * 3600000).toISOString()
      break
    }
    case 'standup':
      requireAccess(v)
      return { job: begin(s, at) }
    case 'check':
      if (v.mode === 'LIVE') throw new Refusal('Simulation is disabled.')
      if (s.check !== a.check) invalidate(s)
      s.check = a.check
      break
    case 'decision': {
      requireAccess(v)
      const m = s.meetings.find((x) => x.id === a.id)
      if (!m || readMeeting(m, s, v, at).plan?.id !== a.planId)
        throw new Refusal('This plan is out of date. Run another standup.')
      m.decisions[v.role] = { planId: a.planId, value: a.decision }
      break
    }
    case 'schedule': {
      if (a.enabled) requireAccess(v)
      s.scheduled[v.role] = a.enabled
      if (s.scheduled.maya && s.scheduled.sam) {
        s.nextRun = nextStandup(at)
      } else delete s.nextRun
      break
    }
    case 'message':
      return localMessage(s, v, a, at)
    default:
      throw new Refusal('This command is unavailable.')
  }
  return {}
}

// Natural language can never grant access. Forget only one unambiguous match.
export function privacyCommand(
  s: Space,
  v: Viewer,
  text: string,
  at: number,
  source?: Note['source'],
): Change | undefined {
  const q = text
    .toLowerCase()
    .replace(/[.!?]+$/, '')
    .trim()
  if (/^(?:please )?(forget|delete|remove)\b/.test(q)) {
    const term = q
      .replace(
        /^(?:please )?(?:forget|delete|remove)\s*(?:(?:about|my|the|note|on)\s+)*/,
        '',
      )
      .trim()
    const matches = s.notes[v.role].filter(
      (n) => term.length >= 3 && n.text.toLowerCase().includes(term),
    )
    if (source === 'voice' || matches.length !== 1)
      return {
        reply:
          'Please choose the exact note in My notes. I haven’t removed anything.',
      }
    remove(s, v, matches[0].id, at)
    return {
      reply: 'I removed that note and withdrew its contribution to any plan.',
    }
  }
  if (/^(?:please )?(?:share|tell the team|publish)\b/.test(q))
    return {
      reply:
        'Open My notes and review the exact wording and time limit. I’ll only use what you approve there.',
    }
  if (
    /\b(?:what (?:can|could|would|will) you (?:share|tell)|what (?:do you (?:remember|know)|did i say)|where (?:did (?:i|we) leave off|was i)|daily summary|weekly summary|monthly summary)\b/.test(
      q,
    )
  )
    return { reply: recall(s.notes[v.role], q, at) }
}

export function localMessage(
  s: Space,
  v: Viewer,
  a: Extract<Action, { type: 'message' }>,
  at: number,
): Change {
  const text = a.text,
    q = text.toLowerCase()
  const handled = privacyCommand(s, v, text, at, a.source)
  if (handled) return handled
  if (a.excerpt) {
    const lines = a.excerpt
      .split(/[\n.!?]+/)
      .map((x) => x.trim())
      .filter(Boolean)
    const words = q.match(/[a-z]{4,}/g) ?? []
    const score = (l: string) =>
      words.filter((w) => l.toLowerCase().includes(w)).length
    const found = lines.sort((x, y) => score(y) - score(x)).slice(0, 3)
    return {
      reply:
        'These lines look relevant. ' +
        found.join(' · ').slice(0, 600) +
        '\nI haven’t saved the file.',
    }
  }
  if (/^(hi|hey|hello|good morning|thanks|thank you)[!,. ]*$/i.test(text))
    return {
      reply:
        'Hi ' +
        v.names[v.role] +
        '. What’s on your mind? You can tell me about a blocker or ask about your next task.',
    }
  if (
    /\?|^(?:what|when|why|how|can|could|who|should|where|summarize|recap|show|list|help|give me|tell me)\b/i.test(
      text,
    )
  ) {
    if (
      /\b(note|notes|recap|today|summary|remember|memory|week|month|share)\b/.test(
        q,
      ) &&
      !/\b(work|next|task|issue)\b/.test(q)
    )
      return { reply: recall(s.notes[v.role], q, at) }
    if (!authorized(v))
      return {
        reply:
          'I can’t check the linked work right now. Your private notes are still available.',
      }
    if (/\b(jira|tasks|issues|board)\b/.test(q))
      return {
        reply: v.issues
          .map((i) => i.key + ' · ' + i.summary + ' (' + i.status + ')')
          .join('\n'),
      }
    const plan = view(s, v, at).standups[0]?.plan
    if (plan && /\b(next|work|plan|start|standup|blocked)\b/.test(q))
      return { reply: plan.title + '. ' + plan.steps.join(' ') }
    if (
      /\b(next|work|need|status|task|start|cursor|search|standup|plan|adapter|blocked)\b/.test(
        q,
      )
    ) {
      const task = v.issues.find(
        (i) => i.kind === (v.role === 'maya' ? 'search' : 'adapter'),
      )!
      return {
        reply:
          task.key +
          ' · ' +
          task.summary +
          ' is ' +
          task.status.toLowerCase() +
          '. ' +
          (v.role === 'maya'
            ? 'The adapter needs a stable response format and pagination cursor. Has either changed?'
            : 'Run a standup to check the response format and cursor before starting the adapter.'),
      }
    }
    return {
      reply:
        'I can help with your notes and linked work. Try “What do you remember?” or “What should I work on next?”',
    }
  }
  if (
    /\b(?:don’t|don't|do not|never) (?:save|remember|record|store)\b/i.test(
      text,
    )
  )
    return { reply: 'I’ll leave this out of your notebook.' }
  const memory = text
    .replace(
      /^(?:please )?(?:remember(?: that)?|make a note(?: that)?|note(?: that)?|remind me to)[:, ]+/i,
      '',
    )
    .trim()
  if (!memory) return { reply: 'What would you like me to remember?' }
  const note = save(s, v, at, memory, a.source ?? 'chat')
  const follow = note.preview.length
    ? 'You can review the project wording in My notes before sharing.'
    : 'This stays between us.'
  return {
    noteId: note.id,
    reply:
      'I saved a private note. ' +
      follow +
      (/\bformat\b/i.test(text) && !/cursor/i.test(text)
        ? ' Is the pagination cursor settled too?'
        : ''),
  }
}
