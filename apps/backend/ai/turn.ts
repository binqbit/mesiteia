import { projectOnly } from '../../../libs/assistant/privacy'
import {
  grantAutomatic,
  releaseCandidates,
} from '../../../libs/assistant/disclosure'
import { personalContext, workingMemory } from '../../../libs/assistant/context'
import { localReply } from '../../../libs/common/reply-language'
import { captureChat } from '../../../libs/database/chat'
import { recentContext } from '../../../libs/database/summaries'
import { listTasks } from '../../../libs/jobs/tasks'
import type { Query } from '../../../libs/database/store'
import { taskSnapshot } from './voice-context'
import { createHash } from 'node:crypto'
import { allowsMemory } from '../../../libs/assistant/conversation'
import type { State, Action, Result } from '../../../libs/common/contract'
import { save, view, Refusal } from '../../../libs/assistant/workspace'
import {
  authorized,
  type Viewer,
  type Space,
} from '../../../libs/assistant/standup'
import { lockSpace, persist, type Database } from '../../../libs/database/store'
import { meter, settle, type Allocation } from './budget'
import { requestText, RequestRejected } from './text'

type Message = Extract<Action, { type: 'message' }>
export interface PendingTurn {
  allocation: Allocation
  viewer: Viewer
  action: Message
  language?: string
  body: string
  context: string
}
export async function textMemory(
  q: Query,
  space: string,
  state: State,
  s: Space,
  at: number,
) {
  const role = state.role
  const calendar = workingMemory(
    await personalContext(q, space, s, state, at),
    state,
  )
  const previousCalls = await recentContext(q, space, role)
  const tasks = taskSnapshot(await listTasks(q, space, role))
  return { calendar, previousCalls, tasks }
}
export function contextVersion(
  space: string,
  state: State,
  memory?: object,
  withdrawals = 0,
) {
  // Do not let a late answer repopulate a forgotten note or expired plan.
  return createHash('sha256')
    .update(
      JSON.stringify([
        space,
        memory,
        withdrawals,
        state.role,
        state.issues.map((issue) => [issue.key, issue.summary, issue.status]),
        state.notes.map((n) => [n.id, n.sharedUntil]),
        state.standups[0]?.plan?.id,
        state.standups[0]?.plan?.decision,
        state.standups[0]?.id,
        state.standups[0]?.status,
      ]),
    )
    .digest('hex')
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
  // An external charge survives even if the notebook transaction fails.
  // Keep its receipt and release unused funds before attempting any writes.
  await db.tx(async (q) => {
    await meter(q, allocation, response.responseId, response.cost)
    await settle(q, allocation)
  })
  return db.tx(async (q) => {
    const s = await lockSpace(q, allocation.space, viewer.mode, Date.now())
    const at = Date.now(),
      state = view(s, viewer, at)
    const memory = await textMemory(q, allocation.space, state, s, at)
    if (
      context !==
      contextVersion(
        allocation.space,
        state,
        memory,
        s.withdrawals?.[viewer.role],
      )
    )
      return {
        state,
        reply: localReply(
          'Your context changed before I could finish. Please ask again.',
          pending.language,
        ),
      }
    const answer = response.turn
    if (!answer)
      return {
        state,
        reply: localReply(
          'I couldn’t finish the response. Please try a shorter message.',
          pending.language,
        ),
      }
    if (!allowsMemory(action)) return { state, reply: answer.reply }
    let noteId: string | undefined
    const updates = authorized(viewer)
      ? releaseCandidates(viewer.role, action.text, answer.updates ?? [])
      : []
    const content = answer.note ?? updates.join(' ')
    if (content) {
      const note = save(s, viewer, at, content, action.source ?? 'chat')
      if (projectOnly(action.text)) note.projectOnly = true
      noteId = note.id
      grantAutomatic(s, viewer.role, note, at, updates)
      await persist(q, allocation.space, s)
    } else
      await captureChat(
        q,
        allocation.space,
        viewer.role,
        at,
        action,
        answer.memory ?? null,
      )
    const updated = view(s, viewer, at)
    const continuation =
      action.source === 'voice'
        ? undefined
        : contextVersion(
            allocation.space,
            updated,
            await textMemory(q, allocation.space, updated, s, at),
            s.withdrawals?.[viewer.role],
          )
    return {
      state: updated,
      reply: answer.reply,
      noteId,
      continuation,
      topic: continuation ? (answer.topic ?? undefined) : undefined,
    }
  })
}
