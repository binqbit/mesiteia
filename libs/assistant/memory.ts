import { randomUUID } from 'node:crypto'
import type { Note, Role } from '../common/contract'

// Only these literal sentences can enter the discussion. User/model strings are never copied.
export const facts = {
  working: 'Work is in progress.',
  blocked: 'Work is blocked.',
  ready: 'Work is ready for review.',
  done: 'The current task is complete.',
  help: 'Help is needed to unblock the task.',
  stable: 'The response format is stable.',
  changing: 'The response format may change.',
  fixed: 'The pagination cursor is stable.',
  moving: 'The pagination cursor will change.',
  mock: 'The adapter can be tested with sample responses.',
  pending: 'The staging check is still pending.',
  risk: 'The deployed version may be wrong. Verify staging before testing.',
} as const

export function restricted(text: string) {
  return /(?:\b(?:private|secret|confidential|off the record|between us|keep it to yourself|keep this to yourself|just for me|not for (?:the )?(?:team|sharing|standup)|no sharing|(?:never|don['’]?t|do not) (?:share|tell|mention|disclose|forward|report|publish))\b|не (?:треба |потрібно |хочу |можна )?(?:це |нікому )?(?:ділитись|ділитися|розповідати|розповідай|кажи|ділись|ділися|поширюй|передавай|розкривай|рассказывай|говори|делись)|тільки (?:для мене|між нами)|особисте|приватн|конфіденц|між нами|между нами)/iu.test(
    text,
  )
}

export function preview(text: string, owner: Role): string[] {
  const s = text.toLowerCase().replaceAll('’', "'")
  if (
    restricted(s) ||
    /\?|\b(private|secret|confidential|maybe|might|unsure|never share|do not (share|tell)|don't (share|tell)|not sure)\b/.test(
      s,
    )
  )
    return []
  const result: string[] = []
  if (
    !/\b(?:not|never|if|maybe|would|might|isn't|will be|no longer)\b|можливо|якщо|мабуть|не буде|не готов|не (?:заверш|викон|закінч|закри|дороби|заблок|працюю)|немає блокер/iu.test(
      s,
    )
  ) {
    if (
      /\b(?:my |the |this )?(?:work|task|ticket|issue|feature|build|adapter|implementation) is (?:ready for review|ready to review)\b|готов[аоеі]? до (?:рев[’']?ю|перевірки)/iu.test(
        s,
      )
    )
      result.push(facts.ready)
    else if (
      /\b(?:(?:the |my |this )?(?:task|ticket|work|issue) is (?:complete|done|finished)|i (?:finished|completed) (?:my|the|this) (?:task|ticket|work))\b|(?:завдання|задач[ау]) (?:виконано|завершено)|(?:завершив|завершила|закінчи[вл]а?|дороби[вл]а?|закри[вл]а?) (?:це |цю |свою )?(?:завдання|задачу|таску)|(?:задачу|завдання) (?:вже )?(?:закри|дороби|заверши)(?:в|ла)/iu.test(
        s,
      )
    )
      result.push(facts.done)
    else if (
      /\b(?:i am|i'm|(?:my |the )?(?:work|task|ticket|issue)) (?:is )?blocked\b|(?:завдання|задача|робота|я) заблокован|у мене (?:є )?блокер|я застряг(?:ла)? (?:на|з) (?:задач|завдан)|(?:задача|завдання) (?:на паузі|заблокован)/iu.test(
        s,
      )
    )
      result.push(facts.blocked)
    else if (
      /\b(?:i am working on|i'm working on|(?:task|ticket|work|issue) is in progress)\b|працюю над|(?:задача|завдання) (?:в|у) роботі/iu.test(
        s,
      )
    )
      result.push(facts.working)
    if (
      /\bi need help (?:with (?:my|the) (?:work|task|ticket)|unblocking)\b|потрібна допомога (?:з|із) (?:задачею|завданням)/iu.test(
        s,
      )
    )
      result.push(facts.help)
  }
  if (owner === 'maya') {
    const change =
      "(?:will change|is changing|is not stable|isn't stable|may change|will move|is moving|is not fixed)"
    const stable =
      "(?:(?:is |looks |stays |'s )?(?:stable|settled|fixed|final|locked|ready|unchanged))"
    for (const [subject, yes, no] of [
      [
        '(?:response (?:format|shape|schema)|format|schema)',
        facts.stable,
        facts.changing,
      ],
      [
        '(?:cursor|pagination|way we get the next page)',
        facts.fixed,
        facts.moving,
      ],
    ]) {
      const matches = (pattern: string) =>
        new RegExp('\\b' + subject + '\\s*' + pattern + '\\b').test(s)
      if (matches(change)) result.push(no)
      else if (matches(stable)) result.push(yes)
    }
    if (
      /\b(?:format and (?:the )?cursor|cursor and (?:the )?format) are (stable|fixed)\b/.test(
        s,
      )
    )
      result.push(facts.stable, facts.fixed)
    if (
      /\b(still need to test|check (?:is )?(?:still )?pending|waiting for (?:the )?(?:test|check)|haven't tested)\b/.test(
        s,
      )
    )
      result.push(facts.pending)
  }
  if (
    owner === 'sam' &&
    /\b(can (?:use|start with|test with|work with) (?:sample (?:data|responses)|mocks)|mocks (?:are |will work|work)|sample (?:responses|data) (?:are fine|work)|adapter can be tested with sample responses)\b/.test(
      s,
    ) &&
    !/\b(no|not|cannot|can't|unsafe)\b/.test(s)
  )
    result.push(facts.mock)
  if (
    /\b(wrong (?:build|version)|deployed version may be wrong|deployment (?:problem|issue)|deployed (?:the )?wrong)\b/.test(
      s,
    )
  )
    result.push(facts.risk)
  if (
    /\b(away|busy|unavailable|off|out of office|can't work|cannot work|booked|on (?:vacation|leave))\b/.test(
      s,
    ) &&
    !/\b(not (?:away|busy|unavailable|off)|no longer)\b/.test(s)
  ) {
    const days = s.match(/\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/g)
    if (days?.length === 1)
      result.push(
        'Unavailable on ' + days[0][0].toUpperCase() + days[0].slice(1) + '.',
      )
  }
  if (
    /(?:буду (?:зайнят|недоступн)|у відпустці|у мене вихідний|мене не буде|не зможу (?:працювати|взяти)|я (?:зайнят|недоступн))/u.test(
      s,
    ) &&
    !/не (?:буду зайнят|зайнят|у відпустці)|можливо|якщо|мабуть/u.test(s)
  ) {
    const weekdays = [
      [/понеділок/gu, 'Monday'],
      [/вівторок/gu, 'Tuesday'],
      [/серед[ау]/gu, 'Wednesday'],
      [/четвер(?![а-яієї])/gu, 'Thursday'],
      [/п[’']?ятниц[яю]/gu, 'Friday'],
      [/субот[ау]/gu, 'Saturday'],
      [/неділ[яю]/gu, 'Sunday'],
    ] as const
    const matches = weekdays.flatMap(([pattern, day]) =>
      Array.from(s.matchAll(pattern), () => day),
    )
    if (matches.length === 1) result.push('Unavailable on ' + matches[0] + '.')
  }
  return [...new Set(result)]
}

export function createNote(
  text: string,
  role: Role,
  at: number,
  source: Note['source'] = 'manual',
): Note {
  return {
    id: randomUUID(),
    source,
    updatedAt: new Date(at).toISOString(),
    text,
    preview: preview(text, role),
  }
}
export function active(note: Note, at: number) {
  return !!note.sharedUntil && Date.parse(note.sharedUntil) > at
}
export function ownNotes(notes: Note[], at: number): Note[] {
  return notes.map((note) =>
    active(note, at) ? note : { ...note, sharedUntil: undefined },
  )
}

export function recall(notes: Note[], query: string, at: number): string {
  const q = query.toLowerCase()
  const days = /month/.test(q)
    ? 30
    : /week/.test(q)
      ? 7
      : /today|daily/.test(q)
        ? 1
        : 0
  const relevant = days
    ? notes.filter((n) => at - Date.parse(n.updatedAt) < days * 86400000)
    : notes
  if (/share|tell (?:the|my)|disclose/.test(q)) {
    const allowed = relevant
      .filter((n) => active(n, at))
      .flatMap((n) => n.preview)
    return allowed.length
      ? 'Here’s the exact wording I can use in standup. ' +
          [...new Set(allowed)].join(' ')
      : 'You haven’t shared any current notes. You can review the wording in My notes.'
  }
  if (!relevant.length)
    return days
      ? 'I have no notes from that period.'
      : 'Your notebook is empty. What would you like me to remember?'
  return (
    'From your ' +
    (days ? 'last ' + days + ' day' + (days > 1 ? 's' : '') : 'latest notes') +
    ' — ' +
    relevant
      .slice(0, 4)
      .map((n) => n.text.slice(0, 300))
      .join(' · ')
  )
}
