import { personalContext } from '../../../libs/assistant/context'
import { allowsMemory } from '../../../libs/assistant/conversation'
import {
  projectOnly,
  restricted,
  withdrawalScope,
} from '../../../libs/assistant/privacy'
import { contact } from '../../../libs/assistant/colleagues'
import { colleagueRequest } from '../../../libs/common/colleagues'
import { view, withdrawByRequest } from '../../../libs/assistant/workspace'
import { CallControls } from './controls'
import {
  CallSummaries,
  callerText,
  callerLanguage,
  notebookVersion,
  type CallReceipt,
} from './summary'
import { callContext, recall, taskSnapshot, voiceTask } from './voice-context'
import { authorized, type Viewer } from '../../../libs/assistant/standup'
import { Refusal, save } from '../../../libs/assistant/workspace'
import {
  claim,
  lockSpace,
  persist,
  type Database,
} from '../../../libs/database/store'
import { listTasks } from '../../../libs/jobs/tasks'
import {
  RealtimeCalls,
  validateOffer,
  VoiceSetupError,
  type VoiceTranscript,
  type VoiceToolArgs,
  type VoiceToolName,
} from '../voice'
import { meter, settle, type Allocation, type Funding } from './budget'

const limits = { maxSeconds: 60, maxResponses: 8, maxOutputTokens: 320 }
// Eight audio-priced turns with room for history and tools. The reserve
// margin also covers the short input transcription for the private recap.
export const callHold =
  limits.maxResponses * (16000 * 10 + limits.maxOutputTokens * 20)
interface Active {
  id?: string
  allocation: Allocation
  viewer: Viewer
  day: number
  initialNotebook?: string
  language?: string
  teamContext?: boolean
  turns: VoiceTranscript[]
  receipts: CallReceipt[]
  timer?: NodeJS.Timeout
  snapshot?: string
  requested: Map<string, number>
  privateExcerpts: string[]
}
const identity = (space: string, v: Viewer) => space + '/' + v.role

function usageCost(usage: Record<string, unknown>) {
  const input = Number(usage.input_tokens),
    output = Number(usage.output_tokens)
  if (!usage.transcription) return input * 10 + output * 20
  if (typeof usage.seconds === 'number') return Math.ceil(usage.seconds * 50)
  return input * 3 + output * 5
}

export class Calls {
  readonly controls = new CallControls()
  private readonly active = new Map<string, Active>()
  private readonly client: RealtimeCalls
  private readonly summaries: CallSummaries
  constructor(
    private readonly db: Database,
    config: Funding,
  ) {
    this.summaries = new CallSummaries(db, config)
    this.client = new RealtimeCalls({
      enabled: config.voice,
      apiKey: config.key,
      ...limits,
      onUsage: async (owner, _id, response, usage) => {
        const context = this.active.get(owner)
        if (!context) return false
        const left = await this.db.tx((q) =>
          meter(q, context.allocation, response, usageCost(usage)),
        )
        if (context.day !== Math.floor(Date.now() / 86400000) || left <= 0)
          return false
        return left < (2 * callHold) / limits.maxResponses ? 'low' : true
      },
      onTranscript: async (owner, id, turn) => {
        const context = this.active.get(owner)
        if (!context) return
        context.turns.push(turn)
        // Automatic grants are prepared only after hangup. A request about
        // *previously* shared work takes effect now, without a model or credit.
        if (
          turn.role !== 'user' ||
          turn.interrupted ||
          !withdrawalScope(turn.text, true)
        )
          return
        const { viewer, allocation } = context
        const result = await this.db.tx(async (q) => {
          const s = await lockSpace(
            q,
            allocation.space,
            viewer.mode,
            Date.now(),
          )
          if (this.active.get(owner) !== context) return
          const receipt = withdrawByRequest(
            s,
            viewer.role,
            turn.text,
            Date.now(),
          )
          if (receipt) await persist(q, allocation.space, s)
          return receipt
        })
        if (result)
          this.client.update(
            owner,
            id,
            JSON.stringify({ sharingReceipt: result.reply }),
          )
      },
      onTool: (owner, name, args, id) => this.tool(owner, name, args, id),
      onEnd: async (owner, id, confirmed) => {
        const current = this.active.get(owner)
        this.controls.close(id)
        if (!current) return
        clearTimeout(current.timer)
        try {
          if (confirmed) await this.db.tx((q) => settle(q, current.allocation))
          current.language = callerLanguage(current.turns, current.language)
          await this.summaries.begin(
            current.allocation,
            current.viewer,
            id,
            current.teamContext
              ? current.turns.filter((t) => t.role === 'user')
              : current.turns,
            current.receipts,
            current.initialNotebook,
            current.language,
          )
        } finally {
          // Reset can now delete the pending summary. A late result only
          // updates an existing row and cannot restore cleared history.
          this.active.delete(owner)
          clearTimeout(current.timer)
        }
      },
    })
  }

  private async tool(
    owner: string,
    name: VoiceToolName,
    args: VoiceToolArgs,
    operation: string,
  ) {
    const context = this.active.get(owner)
    if (!context) throw Error('Call ended')
    if (name === 'control' || name === 'volume')
      return this.controls.enqueue(context.id ?? '', args.action, args.percent)
    const { viewer, allocation } = context
    const { space } = allocation
    try {
      const outcome = await this.db.tx(async (q) => {
        const at = Date.now()
        const s = await lockSpace(q, space, viewer.mode, at)
        if (this.active.get(owner) !== context) throw Error('Call ended')
        if (name === 'colleague') {
          if (viewer.privateOnly)
            return { delivered: false, error: 'This conversation is private.' }
          const text = callerText(context.turns)
          if (
            !text ||
            context.turns.some((t) => t.role === 'user' && t.interrupted) ||
            restricted(text)
          )
            return {
              delivered: false,
              error: 'No confirmed permission to contact a teammate.',
            }
          const request = colleagueRequest.parse(args)
          if (!(await claim(q, space, 'tool/' + operation, at + 86400000)))
            return { error: 'Check the previous delivery.' }
          const { reply, exchange } = contact(s, viewer, request, at)
          if (!exchange) return { error: reply }
          context.teamContext = true
          context.privateExcerpts.push(reply)
          await persist(q, space, s)
          return { delivered: true, reply, validUntil: exchange.validUntil }
        }
        if (name === 'calendar' && args.day) {
          const c = await personalContext(
            q,
            space,
            s,
            view(s, viewer, at),
            at,
            args.day,
          )
          const periods = [c.today, c.week, c.month].map((p) => ({
            from: p.start,
            to: p.end,
            summary: p.summary.slice(0, 1100),
          }))
          context.privateExcerpts.push(...periods.map((p) => p.summary))
          return { periods }
        }
        if (name === 'task')
          return voiceTask(
            q,
            allocation,
            viewer,
            args,
            operation,
            context.privateExcerpts,
          )
        if (name === 'recall') {
          const data = await recall(q, space, viewer, s, args.query)
          // A deletion during the call cannot retract what the model already
          // received. Keep guarding those phrases until this session ends.
          context.privateExcerpts.push(
            ...data.privateNotes.map((note) => note.text),
            ...data.previousCalls.flatMap((call) => [call.title, call.excerpt]),
          )
          return data
        }
        if (name !== 'note' || !args.text?.trim()) return { saved: false }
        const text = callerText(context.turns)
        if (
          !text ||
          context.turns.some((t) => t.role === 'user' && t.interrupted) ||
          !allowsMemory({ type: 'message', source: 'voice', text })
        )
          return {
            saved: false,
            error: 'No confirmed permission to save this note.',
          }
        if (await claim(q, space, 'tool/' + operation, at + 86400000)) {
          const note = save(s, viewer, at, args.text.trim(), 'voice')
          if (projectOnly(text)) note.projectOnly = true
          if (restricted(text)) note.preview = []
          await persist(q, space, s)
        }
        return { saved: true }
      })
      if (name === 'task' && 'id' in outcome && 'version' in outcome) {
        if (args.action === 'accept' || args.action === 'update')
          context.requested.set(outcome.id, outcome.version)
        else if (args.action === 'cancel') context.requested.delete(outcome.id)
      }
      if ((name === 'task' && args.action !== 'status') || name === 'note')
        context.receipts.push({ name, action: args.action, outcome })
      return outcome
    } catch (error) {
      if (error instanceof Refusal) return { error: error.message }
      throw error
    }
  }

  // A task outlives the call. Read a new committed snapshot on each tick and
  // coalesce unchanged states. Never block an audio event on worker progress.
  private follow(owner: string, context: Active) {
    const poll = async () => {
      if (!context.id || this.active.get(owner) !== context) return
      try {
        const tasks = await this.db.tx((q) =>
          listTasks(q, context.allocation.space, context.viewer.role),
        )
        const current = taskSnapshot(tasks)
        const snapshot = JSON.stringify({ tasks: current })
        if (
          this.active.get(owner) === context &&
          context.snapshot !== snapshot
        ) {
          const readyTaskIds = current
            .filter(
              (task) =>
                context.requested.get(task.id) === task.version &&
                ['completed', 'waiting', 'failed', 'unknown'].includes(
                  task.status,
                ),
            )
            .map((task) => task.id)
          const notify = readyTaskIds.length > 0
          const update = notify
            ? JSON.stringify({ tasks: current, readyTaskIds })
            : snapshot
          if (this.client.update(owner, context.id, update, notify)) {
            for (const id of readyTaskIds) context.requested.delete(id)
            context.snapshot = snapshot
          }
        }
      } catch {
        // Retry a read only. A missed update cannot restart a task.
      }
      if (this.active.get(owner) === context)
        context.timer = setTimeout(poll, 1250)
    }
    context.timer = setTimeout(poll, 1250)
  }

  async open(
    allocation: Allocation,
    v: Viewer,
    sdp: string,
    language?: string,
  ) {
    const owner = identity(allocation.space, v)
    try {
      validateOffer(sdp)
      if (this.active.has(owner)) throw Error('Already connected')
    } catch {
      await this.db.tx((q) => settle(q, allocation))
      throw new Refusal(
        'Start a new audio-only call after ending any active call.',
      )
    }
    const active: Active = {
      allocation,
      viewer: v,
      language,
      day: Math.floor(Date.now() / 86400000),
      turns: [],
      receipts: [],
      requested: new Map(),
      privateExcerpts: [],
    }
    this.active.set(owner, active)
    let opening = false
    try {
      const initial = await this.db.tx(async (q) => {
        const s = await lockSpace(q, allocation.space, v.mode, Date.now())
        active.initialNotebook = notebookVersion(
          s.notes[v.role],
          s.withdrawals?.[v.role],
        )
        return callContext(q, allocation.space, v, s)
      })
      active.teamContext = initial.teamContext
      active.privateExcerpts = initial.privateExcerpts
      active.snapshot = JSON.stringify({ tasks: taskSnapshot(initial.tasks) })
      opening = true
      const call = await this.client.open(owner, sdp, initial.context, language)
      active.id = call.id
      this.controls.open(allocation.space, v.role, call.id)
      this.follow(owner, active)
      return { ...call, controls: true as const }
    } catch (error) {
      if (this.active.get(owner) === active) this.active.delete(owner)
      if (!opening) await this.db.tx((q) => settle(q, allocation))
      if (error instanceof VoiceSetupError) throw new Refusal(error.message)
      throw new Refusal(
        'I couldn’t connect to OpenAI. You can still use chat and My notes.',
      )
    }
  }
  hasActive(space: string) {
    return [...this.active.values()].some(
      (call) => call.allocation.space === space,
    )
  }
  async end(space: string, v: Viewer, id: string) {
    const owner = identity(space, v)
    const context = this.active.get(owner)
    if (context?.id === id && !authorized(v)) delete context.initialNotebook
    await this.client.end(owner, id)
    if (context?.id === id) return context.language
  }
  async close() {
    await this.client.close()
    await this.summaries.close()
  }
}
