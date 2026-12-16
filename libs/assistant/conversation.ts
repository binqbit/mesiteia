import type { Action, State } from '../common/contract'
import { preview, recall } from './memory'

export type Message = Extract<Action, { type: 'message' }>
export const localGuidance =
  'I haven’t saved anything. Start with “Remember” to keep a private note, or ask me about your plan.'
type Reply = { reply: string } | { memory: string }

export function allowsMemory(message: Message) {
  return (
    !message.excerpt &&
    !/off the record|no (?:notes|recording|summary|memory)\b|без запис[уи]|не роби (?:заміток|нотаток|підсумку)/iu.test(
      message.text,
    ) &&
    !/не (?:треба |потрібно |надо |нужно |хочу (?:щоб ти |чтобы ты )?)?(?:це |нічого |цю розмову |це все |это |ничего |этот разговор )?(?:запам[’'ʼ]?ятовуй|зберігай|записуй|зберігати|записувати|сохраняй|запоминай|записывай|сохранять|записывать|запоминать)/iu.test(
      message.text,
    ) &&
    !/\b(?:don['’]?t|do not|never) (?:ever |want you to )?(?:save|remember|record|store|keep|take notes|summari[sz]e)\b/i.test(
      message.text,
    )
  )
}

function extractLines(excerpt: string, query: string) {
  const lines = excerpt
    .split(/[\n.!?]+/)
    .map((line) => line.trim())
    .filter(Boolean)
  const words = query.match(/\p{L}{4,}/gu) ?? []
  const score = (line: string) =>
    words.filter((word) => line.toLowerCase().includes(word)).length
  const found = lines.sort((a, b) => score(b) - score(a)).slice(0, 3)
  return (
    'These lines look relevant. ' +
    found.join(' · ').slice(0, 600) +
    '\nI haven’t saved the file.'
  )
}

// Only classify the question. Never normalize the owner's note, an issue
// title or file contents to match a command in another language.
function answerQuestion(state: State, query: string, at: number) {
  const board =
    /\b(jira|tasks|issues|board)\b|джир[аіеу]|дош(?:ка|ці|ку)|доск[аеу]|мої (?:задачі|завдання)|мои (?:задачи|задания)|список (?:задач|завдан|задан)/u.test(
      query,
    )
  const next =
    /\b(next|work|plan|start|standup|blocked)\b|далі|дальше|робити|делать|працювати|работать|почати|начать|план|дейлік|дейлик|стендап|заблокован/u.test(
      query,
    )
  const taskQuestion =
    next ||
    /\b(need|status|task|issue|cursor|search|adapter)\b|статус|завдан|задан|задач|курсор|пошук|поиск|адаптер/u.test(
      query,
    )
  if (/поділитися|поделиться|розповісти іншим|рассказать другим/u.test(query))
    return recall(state.notes, 'share', at)
  if (!board && !taskQuestion) {
    if (/тиждень|тижнев|недел/u.test(query))
      return recall(state.notes, 'week', at)
    if (/місяц|месяц/u.test(query)) return recall(state.notes, 'month', at)
    if (/сьогодні|сегодня/u.test(query)) return recall(state.notes, 'today', at)
    if (
      /\b(note|notes|recap|today|summary|remember|memory|week|month|share)\b|нотат|заміт|заметк|підсум|итог|пам[’'ʼ]?ят|помниш|память/u.test(
        query,
      )
    )
      return recall(state.notes, query, at)
  }
  if (!state.issues.length)
    return 'I can’t check the linked work right now. Your private notes are still available.'
  const issue = (i: State['issues'][number]) =>
    i.key + ' · ' + i.summary + ' (' + i.status + ')'
  if (board) return state.issues.map(issue).join('\n')

  const plan = state.standups[0]?.plan
  if (plan && plan.decision !== 'declined' && next)
    return [plan.title, ...plan.steps].join('\n')
  const task = state.issues.find(
    (i) => i.kind === (state.role === 'maya' ? 'search' : 'adapter'),
  )
  if (task && taskQuestion) {
    const followUp =
      state.role === 'maya'
        ? 'The adapter needs a stable response format and pagination cursor. Has either changed?'
        : 'Run a standup to check the response format and cursor before starting the adapter.'
    return issue(task) + '\n' + followUp
  }
  return 'I can help with your notes and linked work. Try “What do you remember?” or “What should I work on next?”'
}

// Dictated note content and selected facts can outlive a turn. Casual conversation cannot.
export function interpretLocal(
  state: State,
  message: Message,
  at: number,
): Reply {
  const { text, excerpt } = message,
    query = text.toLowerCase()
  if (excerpt) return { reply: extractLines(excerpt, query) }
  if (!allowsMemory(message))
    return { reply: 'I’ll leave this out of your notebook.' }
  const dictated =
    text.match(
      /^(?:please )?(?:remember(?: that)?|make a note(?: that)?|note(?: that)?|remind me to)[:, ]+(.+)$/is,
    ) ??
    text.match(
      /^(?:(?:будь ласка|пожалуйста)[, ]+)?(?:запам[’'ʼ]?ятай|запомни|запиши|зроби нотатку|сделай заметку|нагадай мені|напомни мне)(?:[, ]+(?:будь ласка|пожалуйста))?(?:[, ]+(?:що|что))?[:, ]+(.+)$/isu,
    )
  if (dictated?.[1].trim()) return { memory: dictated[1].trim() }
  if (
    /^(hi|hey|hello|good morning|thanks|thank you|привіт|вітаю|доброго (?:ранку|вечора)|добрий (?:ранок|день|вечір)|дякую|привет|здравствуй(?:те)?|доброе утро|добрый (?:день|вечер)|спасибо)[!,. ]*$/iu.test(
      text,
    )
  )
    return {
      reply:
        'Hi ' +
        state.names[state.role] +
        '. What’s on your mind? You can tell me about a blocker or ask about your next task.',
    }
  if (
    /\?|^(?:what|when|why|how|can|could|who|should|where|summarize|recap|show|list|help|give me|tell me)\b|^(?:що|что|коли|когда|як|как|хто|кто|де|где|з чого|с чего|над чим|над чем|чим|чем|покажи|розкажи|расскажи|підкажи|подскажи|які|какие|підсумуй|мої|мои|назви|назови)(?:\s|$)/iu.test(
      text,
    )
  )
    return { reply: answerQuestion(state, query, at) }
  const facts = preview(text, state.role)
  if (facts.length) return { memory: facts.join(' ') }
  return { reply: localGuidance }
}
