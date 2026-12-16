import type { State, Action, Result } from '../../../libs/common/contract'
import { save, view, Refusal } from '../../../libs/assistant/workspace'
import type { Viewer } from '../../../libs/assistant/standup'
import { lockSpace, persist, type Database } from '../../../libs/database/store'
import { meter, settle, type Allocation } from './budget'
import { requestText, RequestRejected } from './text'

type Message = Extract<Action, { type: 'message' }>
export interface PendingTurn {
  allocation: Allocation
  viewer: Viewer
  action: Message
  body: string
  context: string
}
export function contextVersion(state: State) {
  // Do not let a late answer repopulate a forgotten note or expired plan.
  return JSON.stringify([
    state.notes.map((n) => n.id),
    state.standups[0]?.id,
    state.standups[0]?.status,
  ])
}
export async function completeText(
  db: Database,
  key: string,
  pending: PendingTurn,
  transport: typeof fetch,
): Promise<Result> {
  const { allocation, viewer, action, body, context } = pending
  const response = await requestText(key, body, transport).catch(
    async (error) => {
      if (error instanceof RequestRejected)
        await db.tx((q) => settle(q, allocation))
      if (error instanceof Refusal) throw error
      throw new Refusal(
        'OpenAI did not return a usable response. No note was saved. Use My notes to continue.',
      )
    },
  )
  return db.tx(async (q) => {
    const s = await lockSpace(q, allocation.space, viewer.mode, Date.now())
    await meter(q, allocation, response.responseId, response.cost)
    await settle(q, allocation)
    const at = Date.now(),
      state = view(s, viewer, at)
    if (context !== contextVersion(state))
      return {
        state,
        reply: 'Your context changed before I could finish. Please ask again.',
      }
    const answer = response.turn
    if (!answer)
      return {
        state,
        reply: 'I couldn’t finish the response. Please try a shorter message.',
      }
    const canSave =
      !action.excerpt &&
      !/\b(?:don’t|don't|do not|never) (?:save|remember|record|store)\b/i.test(
        action.text,
      )
    if (!answer.note || !canSave) return { state, reply: answer.reply }
    const note = save(s, viewer, at, answer.note, action.source ?? 'chat')
    await persist(q, allocation.space, s)
    return { state: view(s, viewer, at), reply: answer.reply, noteId: note.id }
  })
}
