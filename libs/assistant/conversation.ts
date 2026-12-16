import type { Action, State } from '../common/contract'
import { preview, recall } from './memory'

export type Message = Extract<Action, { type: 'message' }>
export const localGuidance =
  'I haven’t saved anything. Start with “Remember” to keep a private note, or ask me about your plan.'
type Reply = { reply: string } | { memory: string }

export function allowsMemory(message: Message) {
  return (
    !message.excerpt &&
    !/off the record|no (?:notes|recording|summary|memory)\b|без запису|не роби (?:заміток|нотаток|підсумку)/iu.test(
      message.text,
    ) &&
    !/не (?:треба |потрібно |хочу (?:щоб ти )?)?(?:це |нічого |цю розмову |це все )?(?:запам[’']?ятовуй|зберігай|записуй|зберігати|записувати|сохраняй|запоминай)/iu.test(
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
  const words = query.match(/[a-z]{4,}/g) ?? []
  const score = (line: string) =>
    words.filter((word) => line.toLowerCase().includes(word)).length
  const found = lines.sort((a, b) => score(b) - score(a)).slice(0, 3)
  return (
    'These lines look relevant. ' +
    found.join(' · ').slice(0, 600) +
    '\nI haven’t saved the file.'
  )
}

function answerQuestion(state: State, query: string, at: number) {
  if (
    /\b(note|notes|recap|today|summary|remember|memory|week|month|share)\b/.test(
      query,
    ) &&
    !/\b(work|next|task|issue)\b/.test(query)
  )
    return recall(state.notes, query, at)
  if (!state.issues.length)
    return 'I can’t check the linked work right now. Your private notes are still available.'
  if (/\b(jira|tasks|issues|board)\b/.test(query))
    return state.issues
      .map((i) => i.key + ' · ' + i.summary + ' (' + i.status + ')')
      .join('\n')

  const plan = state.standups[0]?.plan
  if (
    plan &&
    plan.decision !== 'declined' &&
    /\b(next|work|plan|start|standup|blocked)\b/.test(query)
  )
    return plan.title + '. ' + plan.steps.join(' ')
  const task = state.issues.find(
    (i) => i.kind === (state.role === 'maya' ? 'search' : 'adapter'),
  )
  if (
    task &&
    /\b(next|work|need|status|task|start|cursor|search|standup|plan|adapter|blocked)\b/.test(
      query,
    )
  ) {
    const followUp =
      state.role === 'maya'
        ? 'The adapter needs a stable response format and pagination cursor. Has either changed?'
        : 'Run a standup to check the response format and cursor before starting the adapter.'
    return (
      task.key +
      ' · ' +
      task.summary +
      ' is ' +
      task.status.toLowerCase() +
      '. ' +
      followUp
    )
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
  const dictated = text.match(
    /^(?:please )?(?:remember(?: that)?|make a note(?: that)?|note(?: that)?|remind me to)[:, ]+(.+)$/is,
  )
  if (dictated?.[1].trim()) return { memory: dictated[1].trim() }
  if (/^(hi|hey|hello|good morning|thanks|thank you)[!,. ]*$/i.test(text))
    return {
      reply:
        'Hi ' +
        state.names[state.role] +
        '. What’s on your mind? You can tell me about a blocker or ask about your next task.',
    }
  if (
    /\?|^(?:what|when|why|how|can|could|who|should|where|summarize|recap|show|list|help|give me|tell me)\b/i.test(
      text,
    )
  )
    return { reply: answerQuestion(state, query, at) }
  const facts = preview(text, state.role)
  if (facts.length) return { memory: facts.join(' ') }
  return { reply: localGuidance }
}
