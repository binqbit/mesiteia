import { randomUUID } from 'node:crypto'
import type { Action, Role } from '../common/contract'
import { allowsMemory } from '../assistant/conversation'
import type { Query } from './store'

type Message = Extract<Action, { type: 'message' }>

// Offline chat can remember topics it actually recognized without copying a
// sentence or recording the answer. Saved notes already have their own source.
function localTopic(text: string) {
  if (/\b(?:my issues|my tasks|jira|board)\b|мої завдання/iu.test(text))
    return 'Reviewed the current work list.'
  if (
    /\b(?:standup|work on next|my plan|start next|daily meeting)\b|план на день/iu.test(
      text,
    )
  )
    return 'Discussed the next work step and open dependencies.'
  if (/\b(?:staging|pagination|cursor|adapter)\b/iu.test(text))
    return 'Discussed the search integration and its checks.'
}
export async function captureChat(
  q: Query,
  space: string,
  role: Role,
  at: number,
  action: Message,
  summary?: string | null,
) {
  if (!allowsMemory(action)) return
  const text = summary === undefined ? localTopic(action.text) : summary?.trim()
  if (
    !text ||
    text.length > 600 ||
    text.includes('\0') ||
    text.toLowerCase().includes(action.text.trim().toLowerCase()) ||
    /(?:sk-[a-z0-9_-]{10,}|password\s*[:=]|bearer\s+\S+)/iu.test(text)
  )
    return
  await q(
    'INSERT INTO chat_memories(id,space,role,created,summary) VALUES ($1,$2,$3,$4,$5)',
    [randomUUID(), space, role, at, text],
  )
}
