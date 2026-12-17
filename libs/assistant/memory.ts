import { randomUUID } from 'node:crypto'
import { restricted } from './privacy'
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
  unsettled: 'The pagination cursor may change.',
  mock: 'The adapter can be tested with sample responses.',
  noMock: 'The adapter cannot be tested with sample responses.',
  pending: 'The staging check is still pending.',
  risk: 'The deployed version may be wrong. Verify staging before testing.',
} as const

const states: string[] = [facts.ready, facts.working, facts.blocked, facts.done]
export function factCategory(text: string) {
  if (states.includes(text)) return 'status'
  if (text === facts.stable || text === facts.changing) return 'format'
  if (text === facts.fixed || text === facts.moving || text === facts.unsettled)
    return 'cursor'
  if (text === facts.mock || text === facts.noMock) return 'mocks'
  return text
}

export function preview(text: string, owner: Role): string[] {
  const s = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’ʼ]/gu, "'")
    .replace(/\s+/gu, ' ')
    .trim()
  // Speech recognition often omits question marks. A mention in a
  // question, conditional or expression of doubt cannot establish readiness.
  if (
    restricted(s) ||
    /(?:^|[.!;,] )(?:чи |невже )|можливо|якщо|ймовірно|здається|напевно|мабуть|не (?:впевнен|знаю|певен|можу підтвердити)|сумніваюс/u.test(
      s,
    ) ||
    /\?|(?:^|[.!;,]\s+)(?:is|are|can|could|will|did|does)\s/.test(s) ||
    /\b(?:if|unless|whether|maybe|might|unsure|uncertain|doubt|not (?:sure|convinced|certain|clear)|(?:don't|do not|cannot|can't) (?:think|know|confirm|believe))\b/.test(
      s,
    ) ||
    /(?:'s|\btheir|\byour|\bhis|\bher) (?:task|ticket|issue|work|feature|implementation) is\b/.test(
      s,
    )
  )
    return []
  // Check restrictions across the entire message first. Then resolve facts
  // in speech order, including self-corrections inside a single utterance.
  const latest = new Map<string, string>()
  const clauses = s.split(
    /[.!;,]+|\b(?:actually|correction|i mean)\b|(?:^| )(?:точніше|уточнення|насправді|поправка)(?= |$)/u,
  )
  for (const clause of clauses) {
    // Negation can retract a claim without establishing a replacement.
    // "I'm not blocked" alone does not imply that work is complete.
    if (
      /\b(?:not|no longer|isn't) (?:blocked|ready|finished|complete|done)\b|немає блокер|не заблокован|не (?:готов|заверш|викон)/u.test(
        clause,
      )
    )
      latest.delete('status')
    for (const fact of workFacts(clause.trim(), owner)) {
      latest.set(factCategory(fact), fact)
    }
  }
  return [...latest.values(), ...availability(s)]
}

function workFacts(s: string, owner: Role) {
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
      '(?:will change|is changing|will move|is moving|is going to change)'
    const uncertain =
      "(?:may change|is unstable|(?:is not|isn't|is no longer) (?:stable|fixed|settled|frozen|locked))"
    const stable =
      "(?:(?:is |stays |remains |has been |'s )?(?:stable|settled|fixed|final|locked|unchanged|frozen)|(?:won't|will not) change)"
    for (const [subject, yes, no, maybe] of [
      [
        '(?:response (?:format|shape|schema|structure)|format|schema)',
        facts.stable,
        facts.changing,
        facts.changing,
      ],
      [
        '(?:cursor|pagination|page token|way we get the next page)',
        facts.fixed,
        facts.moving,
        facts.unsettled,
      ],
    ]) {
      const matches = (pattern: string) =>
        new RegExp('\\b' + subject + '\\s*' + pattern + '\\b').test(s)
      if (matches(change)) result.push(no)
      else if (matches(uncertain)) result.push(maybe)
      else if (matches(stable)) result.push(yes)
    }
    if (
      /(?:формат|структура|схема) відповіді (?:зміниться|змінюється|може змінитися|нестабільн|не (?:стабільн|зафіксован))/u.test(
        s,
      )
    )
      result.push(facts.changing)
    else if (
      /(?:формат|структура|схема) відповіді (?:вже )?(?:стабільн(?:ий|а)|зафіксован(?:ий|а|о)|незмінн(?:ий|а)|не зміниться)(?!\p{L})/u.test(
        s,
      )
    )
      result.push(facts.stable)
    if (
      /(?:курсор(?: пагінації)?|токен сторінки) (?:зміниться|змінюється|буде змінено)/u.test(
        s,
      )
    )
      result.push(facts.moving)
    else if (
      /(?:курсор(?: пагінації)?|токен сторінки) (?:може змінитися|нестабільн|не (?:стабільн|зафіксован))/u.test(
        s,
      )
    )
      result.push(facts.unsettled)
    else if (
      /(?:курсор(?: пагінації)?|токен сторінки) (?:вже )?(?:стабільний|зафіксован(?:ий|о)|незмінний|не зміниться)(?!\p{L})/u.test(
        s,
      )
    )
      result.push(facts.fixed)
    const pair =
      /\b(?:format and (?:the )?(?:pagination )?cursor|cursor and (?:the )?(?:response )?format) are (stable|fixed|unstable|not stable|not fixed)\b/.exec(
        s,
      )
    if (pair) {
      if (pair[1] === 'stable' || pair[1] === 'fixed')
        result.push(facts.stable, facts.fixed)
      else result.push(facts.changing, facts.unsettled)
    }
    if (
      /\b(still need to test|check (?:is )?(?:still )?pending|waiting for (?:the )?(?:test|check)|haven't tested)\b/.test(
        s,
      )
    )
      result.push(facts.pending)
  }
  if (owner === 'sam') {
    if (
      /\bi (?:cannot|can't|can no longer) (?:use|start with|test with|work with) (?:sample (?:data|responses)|mocks)\b/.test(
        s,
      ) ||
      /\b(?:mocks|sample responses|sample data) (?:are (?:unavailable|broken|unusable|not usable)|no longer work|don't work|do not work)\b/.test(
        s,
      ) ||
      /\badapter cannot be tested with sample responses\b/.test(s) ||
      /(?:не можу|не можемо) (?:використовувати (?:моки|тестові дані)|працювати (?:з|із) (?:моками|тестовими даними))/u.test(
        s,
      )
    )
      result.push(facts.noMock)
    else if (
      (/\b(?:i|we) can (?:use|start with|test with|work with) (?:sample (?:data|responses)|mocks)\b/.test(
        s,
      ) ||
        /\b(?:mocks|sample responses|sample data) (?:are (?:fine|enough|sufficient|usable)|will work|work)\b/.test(
          s,
        ) ||
        /\badapter can be tested with sample responses\b/.test(s) ||
        /(?:^| )(?:можу|можемо) (?:використовувати (?:моки|тестові дані)|працювати (?:з|із) (?:моками|тестовими даними))/u.test(
          s,
        )) &&
      !/\b(?:no|not|cannot|can't|never|unsafe)\b/.test(s)
    )
      result.push(facts.mock)
  }
  if (
    /\b(wrong (?:build|version)|deployed version may be wrong|deployment (?:problem|issue)|deployed (?:the )?wrong)\b/.test(
      s,
    )
  )
    result.push(facts.risk)
  return result
}

function availability(s: string) {
  const result: string[] = []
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
