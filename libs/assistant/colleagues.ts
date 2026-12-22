import { randomUUID } from 'node:crypto'
import {
  colleagueRequest,
  questions,
  acknowledgements,
  type ColleagueRequest,
  type ColleagueTopic,
  type Exchange,
} from '../common/colleagues'
import type { Role } from '../common/contract'
import { approvedFor } from './project-facts'
import { restricted } from './privacy'
import { answerQuestion } from './answers'
import { authorized, type Space, type Viewer } from './standup'

// The only available evidence is the owner's pre-published project brief.
// A later grant can answer a pending request. A withdrawal removes the answer.
type Channel = Pick<Space, 'exchanges' | 'projectFacts'>
export type ExchangeRecord = Pick<
  Exchange,
  'id' | 'from' | 'to' | 'createdAt' | 'intent' | 'topic'
>

const lifetime = 24 * 60 * 60 * 1000

function normalized(value: string) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll('’', "'")
    .replace(/\s+/gu, ' ')
    .trim()
}

function matchesName(display: string, target: string) {
  const name = normalized(display)
  if (name === target || name.split(' ')[0] === target) return true
  // Common transliterations and Ukrainian case endings for the sample names.
  if (name === 'sam') return /^с[еа]м(?:а|у|ові)?$/u.test(target)
  if (name === 'maya') return /^(?:ма[йї]?[яюі]|майї)$/u.test(target)
  return false
}

function resolveRecipient(v: Viewer, name: string) {
  const target = normalized(name)
  const members = Object.keys(v.names) as Role[]
  const matches = members.filter((role) => matchesName(v.names[role], target))
  if (matches.length !== 1)
    return {
      reply: matches.length
        ? 'More than one person matches. Please use a unique full name from this project.'
        : 'I couldn’t identify that person. Please use their name from this project.',
    }
  const to = matches[0]
  if (to === v.role)
    return { reply: 'That’s your own assistant. Which colleague should I ask?' }
  return { to }
}

function live(record: ExchangeRecord, v: Viewer, at: number) {
  return (
    Date.parse(record.createdAt) + lifetime > at &&
    Object.hasOwn(v.names, record.from) &&
    Object.hasOwn(v.names, record.to)
  )
}

function projectExchange(
  record: ExchangeRecord,
  s: Channel,
  v: Viewer,
  at: number,
): Exchange {
  const { topic, to } = record
  const deadline = Date.parse(record.createdAt) + lifetime
  if (record.intent === 'accepted')
    return {
      ...record,
      question: acknowledgements[topic]!,
      answer: 'The assistant received the update. Jira is unchanged.',
      validUntil: new Date(deadline).toISOString(),
    }

  const grants = approvedFor(s.projectFacts, to, at)
  const approved = new Set(grants.map((f) => f.text))
  const { answer, followUp, evidence } = answerQuestion(topic, approved)
  const expires = grants
    .filter((f) => evidence.includes(f.text))
    .map((f) => f.until)
  return {
    ...record,
    question: questions[topic],
    answer,
    validUntil: new Date(Math.min(deadline, ...expires)).toISOString(),
    ...(to === v.role && followUp && { followUp }),
  }
}

export function inbox(s: Channel, v: Viewer, at: number): Exchange[] {
  if (!authorized(v)) return []
  return (s.exchanges ?? [])
    .filter((x) => (v.role === x.from || v.role === x.to) && live(x, v, at))
    .map((x) => projectExchange(x, s, v, at))
}

interface Delivery {
  reply: string
  exchange?: Exchange
}

export function contact(
  s: Channel,
  v: Viewer,
  request: ColleagueRequest,
  at: number,
): Delivery {
  if (!authorized(v) || !Object.hasOwn(v.names, v.role))
    return { reply: 'I can’t verify access to the linked work right now.' }
  const parsed = colleagueRequest.safeParse(request)
  if (!parsed.success)
    return { reply: 'Please choose one colleague and one project topic.' }
  const { intent, topic, recipient } = parsed.data
  if (intent === 'accepted' && !acknowledgements[topic])
    return { reply: 'Which work item did you accept?' }
  const target = resolveRecipient(v, recipient)
  if (!target.to) return { reply: target.reply }
  const from = v.role,
    to = target.to
  // At most one thread per participant pair, intent and topic within a day.
  const current = (s.exchanges ?? []).filter((x) => live(x, v, at))
  const existing = current.find(
    (x) =>
      x.from === from &&
      x.to === to &&
      x.intent === intent &&
      x.topic === topic,
  )
  const record = existing ?? {
    id: randomUUID(),
    from,
    to,
    intent,
    topic,
    createdAt: new Date(at).toISOString(),
  }
  s.exchanges = [record, ...current.filter((x) => x !== existing)]
  const exchange = projectExchange(record, s, v, at)
  const reply =
    intent === 'accepted'
      ? v.names[to] +
        '’s assistant has your acknowledgement. Jira is unchanged.'
      : v.names[to] + '’s assistant replied, “' + exchange.answer + '”'
  return { reply, exchange }
}

// The local path recognizes explicit requests only. Never forward the rest of
// a chat, quote, attachment or private explanation as an agent message.
const directive =
  /^(?:(?:can you|could you|please|будь ласка|можеш),? )*(ask|tell|message|спитай|запитай|напиши|передай|скажи) (.+)$/u
const boundary =
  /[,:]| (?=(?:about|for|if|whether|what|how|when|can|is|are|has|that|i|i've|про|щодо|за|чи|коли|чому|що|як|якщо|на|я)(?: |$))/u
const acceptance =
  /^(?:(?:that )?i(?:'ve| have)? (?:accepted|took on) (?:the |this )?|(?:що )?я (?:прийняв|прийняла|взяв|взяла)(?: на себе)? (?:це |цю )?)(task|assignment|work|задачу|завдання|adapter task|staging check|pagination task|response format task)$/u
const specificTopics: [ColleagueTopic, RegExp][] = [
  [
    'availability',
    /\b(?:availability|available|unavailable|busy|schedule)\b|доступн|зайнят|вільн/u,
  ],
  ['cursor', /\b(?:cursor|pagination)\b|курсор|пагінац/u],
  ['format', /\b(?:format|schema|contract)\b|формат|схем|контракт/u],
  ['staging', /\b(?:staging|deployment|build)\b|стейдж|збірк|депло/u],
  ['blockers', /\b(?:blocked|blockers?|blocking)\b|блокер|блоку/u],
  ['adapter', /\b(?:adapter|mocks?|samples?)\b|адаптер|тестов[іи] дан/u],
]

function questionTopic(
  prompt: string,
  viewer: Viewer,
): ColleagueTopic | undefined {
  const keys = prompt.match(/\b[a-z][a-z0-9_]*-\d+\b/g)
  if (keys) {
    const work = viewer.issues.find((i) => i.key.toLowerCase() === keys[0])
    if (
      keys.length !== 1 ||
      !work ||
      !['adapter', 'search'].includes(work.kind)
    )
      return
  }
  const hits = specificTopics.filter(([, pattern]) => pattern.test(prompt))
  if (hits.length) return hits.length === 1 ? hits[0][0] : undefined
  if (
    keys ||
    /\b(?:status|progress|update|tasks?|work|search|api)\b|статус|прогрес|оновлен|задач|завдан|робот/u.test(
      prompt,
    )
  )
    return 'status'
}

export function colleagueMessage(
  s: Channel,
  v: Viewer,
  text: string,
  at: number,
): Delivery | undefined {
  const command = normalized(text).replace(/[.!?]+$/, '')
  const match = directive.exec(command)
  if (!match || /^(?:me|мені|мене|мне|меня)(?:[ ,:]|$)/u.test(match[2])) return
  const body = match[2].replace(
    /^(?:(?:у|в) )?(?:(?:агенту|агента|асистента|асистенту) )?/u,
    '',
  )
  const split = body.search(boundary)
  // A verb like “скажи” or “напиши” often addresses this assistant
  // directly. Only intercept a request with a recipient or explicit relay.
  const recipient = (split < 0 ? body : body.slice(0, split)).replace(
    /(?:'s)? (?:assistant|agent)$/,
    '',
  )
  const asking = ['ask', 'спитай', 'запитай'].includes(match[1])
  const prompt = split < 0 ? '' : body.slice(split).replace(/^[,: ]+/, '')
  const accepted = acceptance.exec(prompt)
  const first = recipient.split(' ')[0]
  const named = Object.values(v.names).some(
    (name) => matchesName(name, recipient) || matchesName(name, first),
  )
  const topic = asking ? questionTopic(prompt, v) : undefined
  if (!named && !accepted && !topic) return
  if (split < 1)
    return { reply: 'Which colleague and project topic should I ask about?' }
  if (accepted && !asking)
    return contact(
      s,
      v,
      {
        intent: 'accepted',
        recipient,
        topic: questionTopic(accepted[1], v) ?? 'status',
      },
      at,
    )
  if (!asking)
    return {
      reply:
        'I can pass on “I accepted the task” or ask a work question. I haven’t sent anything.',
    }
  if (
    restricted(prompt) ||
    /\b(?:don't|never|do not|ask|tell)\b|не (?:питай|пиши)|[?!;]/u.test(prompt)
  )
    return {
      reply: 'I haven’t sent anything. Please ask one public project question.',
    }
  if (!topic)
    return {
      reply:
        'Please ask about one shared dependency, status, blocker or availability.',
    }
  return contact(s, v, { intent: 'ask', recipient, topic }, at)
}
