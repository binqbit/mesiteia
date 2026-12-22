import { inbox } from './colleagues'
import { roles } from './scheduling'
import { grantAutomatic, releaseCandidates } from './disclosure'
import { interpretLocal } from './conversation'
import type { Action, Note, Result, Role, State } from '../common/contract'
import { active, createNote, facts, ownNotes, recall } from './memory'
import { projectOnly, withdrawalScope } from './privacy'
import {
  authorized,
  begin,
  invalidate,
  prepareMeeting,
  readMeeting,
  type Space,
  type Viewer,
} from './standup'

export class Refusal extends Error {}
export function view(s: Space, v: Viewer, at: number): State {
  const linked = authorized(v)
  return {
    ...v,
    notes: ownNotes(s.notes[v.role], at),
    standups: linked ? s.meetings.map((m) => readMeeting(m, s, v, at)) : [],
    check: s.check,
    scheduled: s.scheduled[v.role],
    partnerScheduled:
      linked &&
      roles(s)
        .filter((r) => r !== v.role)
        .every((r) => s.scheduled[r]),
    timeZone: s.activity?.members[v.role]?.zone,
    nextRun:
      linked && s.nextRun ? new Date(s.nextRun).toISOString() : undefined,
    exchanges: linked ? inbox(s, v, at) : [],
    preparation: linked ? prepareMeeting(s, v, at) : undefined,
    realtime: false,
    openai: false,
    notice:
      linked || v.privateOnly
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
  const prior = id ? remove(s, v, id, at) : undefined
  const notes = s.notes[v.role]
  if (notes.length >= 500)
    throw new Refusal(
      'Your notebook has reached 500 notes. Remove a note before adding another.',
    )
  const note = createNote(text, v.role, at, source)
  if (v.privateOnly) note.preview = []
  if (
    projectOnly(text) ||
    prior?.projectOnly ||
    (prior && projectOnly(prior.text))
  )
    note.projectOnly = true
  notes.unshift(note)
  return note
}
function remove(s: Space, v: Viewer, id: string, at: number) {
  const note = find(s, v, id)
  s.notes[v.role] = s.notes[v.role].filter((n) => n.id !== id)
  if (active(note, at)) invalidate(s)
  return note
}

function withdraw(s: Space, role: Role, notes: Note[], at: number) {
  const changed = notes.some((n) => active(n, at))
  for (const note of notes) {
    delete note.automatic
    delete note.sharedUntil
    delete note.sharedRevision
  }
  // A provider may still be working on the previous turn. Even a veto
  // before the first grant must prevent that late answer from sharing it.
  s.withdrawals ??= {}
  s.withdrawals[role] = (s.withdrawals[role] ?? 0) + 1
  if (changed) invalidate(s)
  return changed
}

export function withdrawByRequest(
  s: Space,
  role: Role,
  text: string,
  at: number,
) {
  const scope = withdrawalScope(text)
  if (!scope) return
  const notes = s.notes[role]
  const current = notes.filter((note) => active(note, at))
  // A user can share an old note today. Neither its edit time nor its
  // expiry tells us which update was shared last. Pre-upgrade grants
  // without an ordering are withdrawn together if we cannot tell.
  const latest = Math.max(0, ...current.map((n) => n.sharedRevision ?? 0))
  const targets =
    scope === 'all'
      ? current
      : current.filter((n) => (n.sharedRevision ?? 0) === latest)
  const changed = withdraw(s, role, targets, at)
  return {
    reply: !changed
      ? 'There are no active updates to withdraw here.'
      : scope === 'all' || targets.length > 1
        ? 'I stopped sharing your updates here. Your private notes are unchanged.'
        : 'I withdrew the shared update here. Your private notes are unchanged.',
  }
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
      withdraw(s, v.role, [n], at)
      break
    }
    case 'share': {
      requireAccess(v)
      const n = find(s, v, a.id)
      if (!n.preview.length)
        throw new Refusal('There is no approved project wording in this note.')
      delete n.automatic
      n.sharedUntil = new Date(at + a.hours * 3600000).toISOString()
      n.sharedRevision = s.revision + 1
      invalidate(s)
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
      if (!a.enabled) delete s.nextRun
      break
    }
    case 'message':
      return localMessage(s, v, a, at)
    default:
      throw new Refusal('This command is unavailable.')
  }
  return {}
}

// Direct commands cannot bypass the disclosure policy. Forget one unambiguous match.
export function privacyCommand(
  s: Space,
  v: Viewer,
  text: string,
  at: number,
  source?: Note['source'],
  followUp = false,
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
  // “What can you tell me about …?” is an ordinary question. Require
  // either an explicit sharing request or an audience before showing facts.
  const askAboutSharing =
    /^(?:що (?:ти |ви )?(?:можеш|можете|будеш) (?:сказати|розповісти|передати|повідомити)|что (?:ты |вы )?(?:можешь|можете|будешь) (?:сказать|рассказать|передать|сообщить)) (?:іншим|другим|команді|команде|колегам|коллегам|менеджеру|на (?:дейліку|дейлике|стендапі|стендапе))(?: |$)/u.test(
      q,
    ) ||
    /^what (?:can|could|would|will|do) (?:you|i|we) (?:share$|(?:share with|tell) (?:(?:my|the) )?(?:team|others|teammates|manager)\b|share (?:at|in) (?:the )?standup\b)/.test(
      q,
    )
  const publish =
    /^(?:please )?(?:tell the team|publish|share(?:$| (?:this|that|it|with|my|the|these|those|updates?)))\b/.test(
      q,
    )
  if (v.privateOnly && (askAboutSharing || publish))
    return {
      reply: 'This chat is private. No team updates are sent from here.',
    }
  if (askAboutSharing) return { reply: recall(s.notes[v.role], 'share', at) }
  if (publish)
    return {
      reply:
        'I share confirmed project updates automatically. You can review the wording and time limit in My notes.',
    }
  if (
    followUp &&
    /^(?:what did i say|where (?:did (?:i|we) leave off|was i))$/.test(q)
  )
    return
  if (
    /^(?:what do you (?:remember|know)(?: about me)?|what did i say|where (?:did (?:i|we) leave off|was i)|(?:daily|weekly|monthly) summary)$/.test(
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
  const text = a.text
  const withdrawal = withdrawByRequest(s, v.role, text, at)
  if (withdrawal) return withdrawal
  const handled = privacyCommand(s, v, text, at, a.source)
  if (handled) return handled
  const result = interpretLocal(view(s, v, at), a, at)
  if ('reply' in result) return result
  const note = save(s, v, at, result.memory, a.source ?? 'chat')
  if (projectOnly(text)) note.projectOnly = true
  const eligible = authorized(v) ? releaseCandidates(v.role, text) : []
  grantAutomatic(s, v.role, note, at, eligible)
  const follow = note.preview.length
    ? 'The team can now use this update. Review or withdraw it in My notes.'
    : 'This stays between us.'
  return {
    noteId: note.id,
    reply:
      'I saved a note. ' +
      follow +
      (eligible.includes(facts.stable) &&
      !eligible.some(
        (f) => f === facts.fixed || f === facts.moving || f === facts.unsettled,
      )
        ? ' Is the pagination cursor settled too?'
        : ''),
  }
}
