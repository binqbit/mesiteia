import {
  changeTask,
  clearTasks,
  forgetTask,
  listTasks,
} from '../../libs/jobs/tasks'
import { conversation, history } from '../../libs/database/summaries'
import type { Result } from '../../libs/common/contract'
import {
  control,
  privacyCommand,
  Refusal,
  view,
} from '../../libs/assistant/workspace'
import { newSpace, type Viewer } from '../../libs/assistant/standup'
import {
  claim,
  lockSpace,
  persist,
  type Database,
} from '../../libs/database/store'
import type { parseCommand } from './validation'
import {
  availableForAdmission,
  balance,
  reserve,
  type Allocation,
  type Funding,
} from './ai/budget'
import { Calls, callHold } from './ai/calls'
import {
  completeText,
  contextVersion,
  textMemory,
  type PendingTurn,
} from './ai/turn'
import { prepareText } from './ai/text'

type Command = ReturnType<typeof parseCommand>
type Prepared =
  | { kind: 'local'; result: Result }
  | { kind: 'text'; turn: PendingTurn }
  | { kind: 'voice'; allocation: Allocation; sdp: string }

export class Commands {
  private readonly calls?: Calls
  constructor(
    readonly db: Database,
    private readonly config?: Funding,
    private readonly transport: typeof fetch = fetch,
  ) {
    if (config?.voice) this.calls = new Calls(db, config)
  }
  readControls(space: string, role: Viewer['role'], id: string, after: number) {
    return this.calls?.controls.read(space, role, id, after) ?? []
  }
  async endCall(space: string, viewer: Viewer, id: string) {
    await this.calls?.end(space, viewer, id)
  }

  async close() {
    await this.calls?.close()
  }

  async execute(
    space: string,
    v: Viewer,
    a?: Command,
    payerId: string = v.role,
  ): Promise<Result> {
    if (a?.type === 'end') await this.endCall(space, v, a.id)
    const next = await this.prepare(space, v, a, payerId)
    let result: Result
    switch (next.kind) {
      case 'local':
        result = next.result
        break
      case 'text':
        result = await completeText(
          this.db,
          this.config!.key,
          next.turn,
          this.transport,
        )
        break
      case 'voice': {
        const call = await this.calls!.open(next.allocation, v, next.sdp)
        const state = await this.db.tx(async (q) =>
          view(await lockSpace(q, space, v.mode, Date.now()), v, Date.now()),
        )
        result = { state, call }
        break
      }
    }
    await this.db.tx(async (q) => {
      const tasks = await listTasks(q, space, v.role)
      const recent = await history(q, space, v.role)
      if (tasks.length) result.state.tasks = tasks
      if (recent.length) result.state.history = recent
    })
    if (this.config) await this.describeAllowance(payerId, result, this.config)
    return result
  }
  private async describeAllowance(
    payerId: string,
    result: Result,
    config: Funding,
  ) {
    const left = await this.db.tx((q) =>
      balance(q, config, payerId, Date.now()),
    )
    const low = left < Math.max(config.person / 5, 10000)
    result.state.allowance =
      'Est. $' + (left / 1000000).toFixed(3) + ' left · daily reset 00:00 UTC'
    result.state.openai = config.chat && left >= 5000
    result.state.realtime = config.voice && left >= callHold
    if (config.voice && left < callHold) result.state.voiceBudgetLow = true
    if (low)
      result.state.notice ??=
        'Your allowance is low. Keep messages short or save a note directly. Standup still works.'
  }
  private async prepare(
    space: string,
    v: Viewer,
    a: Command | undefined,
    payerId: string,
  ): Promise<Prepared> {
    return this.db.tx(async (q) => {
      const s = await lockSpace(q, space, v.mode, Date.now())
      const at = Date.now(),
        state = view(s, v, at)
      if (!a || a.type === 'switch' || a.type === 'end')
        return { kind: 'local', result: { state } }
      if (a.type === 'history')
        return {
          kind: 'local',
          result: { state, history: await history(q, space, v.role, a.before) },
        }
      if (a.type === 'readConversation')
        return {
          kind: 'local',
          result: {
            state,
            conversation: await conversation(q, space, v.role, a.id),
          },
        }
      const id = v.role + '/' + a.requestId
      if (!(await claim(q, space, id, at + 86400000)))
        return {
          kind: 'local',
          result: {
            state,
            reply:
              'This request was already received. Check your latest notes.',
          },
        }
      if (a.type === 'deleteConversation') {
        await q(
          'DELETE FROM call_summaries WHERE space=$1 AND role=$2 AND id=$3',
          [space, v.role, a.id],
        )
        return { kind: 'local', result: { state } }
      }
      if (a.type === 'cancelTask' || a.type === 'forgetTask') {
        if (a.type === 'cancelTask')
          await changeTask(q, space, v.role, payerId, id, {
            action: 'cancel',
            id: a.id,
            version: a.version,
          })
        else await forgetTask(q, space, v.role, a.id, a.version)
        return { kind: 'local', result: { state } }
      }
      if (a.type === 'reset') {
        if (v.mode === 'LIVE') throw new Refusal('This command is unavailable.')
        if (this.calls?.hasActive(space))
          throw new Refusal(
            'End active calls in this workspace before resetting the demo.',
          )
        await clearTasks(q, space)
        await q('DELETE FROM call_summaries WHERE space=$1', [space])
        const fresh = newSpace(at, v.mode)
        await persist(q, space, fresh)
        return { kind: 'local', result: { state: view(fresh, v, at) } }
      }
      const allocation = { space, owner: payerId, id }
      if (a.type === 'call') {
        if (!this.config?.voice) throw new Refusal('Live calls are disabled.')
        const available = await availableForAdmission(
          q,
          this.config,
          payerId,
          at,
        )
        await reserve(q, allocation, at, available, callHold)
        return { kind: 'voice', allocation, sdp: a.sdp }
      }
      if (a.type === 'message' && a.useOpenAI && this.config?.chat) {
        const command = privacyCommand(s, v, a.text, at, a.source)
        if (command) {
          await persist(q, space, s)
          return {
            kind: 'local',
            result: { state: view(s, v, at), ...command },
          }
        }
        const available = await availableForAdmission(
          q,
          this.config,
          payerId,
          at,
        )
        if (available >= 5000) {
          const memory = await textMemory(q, space, v.role)
          const context = contextVersion(space, state, memory)
          const request = prepareText(
            state,
            a,
            available < this.config.person / 5,
            context,
            memory,
          )
          await reserve(q, allocation, at, available, request.reserve)
          return {
            kind: 'text',
            turn: {
              allocation,
              viewer: v,
              action: a,
              body: request.body,
              context,
            },
          }
        }
      }
      const { job, ...change } = control(s, v, a, at)
      await persist(q, space, s, job)
      return { kind: 'local', result: { state: view(s, v, at), ...change } }
    })
  }
}
