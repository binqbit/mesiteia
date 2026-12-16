import { CallControls } from './controls'
import { boardContext } from './context'
import type { Viewer } from '../../../libs/assistant/standup'
import { Refusal, save } from '../../../libs/assistant/workspace'
import {
  claim,
  lockSpace,
  persist,
  type Database,
} from '../../../libs/database/store'
import { RealtimeCalls, validateOffer, VoiceSetupError } from '../voice'
import { meter, settle, type Allocation, type Funding } from './budget'

const limits = { maxSeconds: 60, maxResponses: 8, maxOutputTokens: 320 }
// Reserve eight audio-priced turns with room for history and tool results.
export const callHold =
  limits.maxResponses * (16000 * 10 + limits.maxOutputTokens * 20)
interface Active {
  id?: string
  allocation: Allocation
  viewer: Viewer
  day: number
}
const identity = (space: string, v: Viewer) => space + '/' + v.role

export class Calls {
  readonly controls = new CallControls()
  private readonly active = new Map<string, Active>()
  private readonly client: RealtimeCalls
  constructor(
    private readonly db: Database,
    config: Funding,
  ) {
    this.client = new RealtimeCalls({
      enabled: config.voice,
      apiKey: config.key,
      ...limits,
      onUsage: async (owner, _id, response, usage) => {
        const context = this.active.get(owner)
        if (!context) return false
        const cost =
          Number(usage.input_tokens) * 10 + Number(usage.output_tokens) * 20
        const left = await this.db.tx((q) =>
          meter(q, context.allocation, response, cost),
        )
        if (context.day !== Math.floor(Date.now() / 86400000) || left <= 0)
          return false
        return left < (2 * callHold) / limits.maxResponses ? 'low' : true
      },
      onTool: async (owner, name, args, id) => {
        const context = this.active.get(owner)
        if (!context) throw Error('Call ended')
        if (name === 'control' || name === 'volume')
          return this.controls.enqueue(
            context.id ?? '',
            args.action,
            args.percent,
          )
        if (name === 'task') return { error: 'Background work is unavailable.' }
        return this.db.tx(async (q) => {
          const {
            viewer,
            allocation: { space },
          } = context
          const at = Date.now(),
            s = await lockSpace(q, space, viewer.mode, at)
          if (this.active.get(owner) !== context) throw Error('Call ended')
          if (name === 'recall')
            return {
              privateNotes: s.notes[viewer.role]
                .slice(0, 4)
                .map((n) => n.text.slice(0, 300)),
            }
          if (!args.text?.trim()) return { saved: false }
          if (await claim(q, space, 'tool/' + id, at + 86400000)) {
            save(s, viewer, at, args.text.trim(), 'voice')
            await persist(q, space, s)
          }
          return { saved: true }
        })
      },
      onEnd: async (owner, _id, confirmed) => {
        const current = this.active.get(owner)
        this.controls.close(_id)
        this.active.delete(owner)
        if (confirmed && current)
          await this.db.tx((q) => settle(q, current.allocation))
      },
    })
  }
  async open(allocation: Allocation, v: Viewer, sdp: string) {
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
    this.active.set(owner, {
      allocation,
      viewer: v,
      day: Math.floor(Date.now() / 86400000),
    })
    try {
      const call = await this.client.open(
        owner,
        sdp,
        JSON.stringify(boardContext(v)),
      )
      this.active.get(owner)!.id = call.id
      this.controls.open(allocation.space, v.role, call.id)
      return { ...call, controls: true as const }
    } catch (error) {
      this.active.delete(owner)
      if (error instanceof VoiceSetupError) throw new Refusal(error.message)
      throw new Refusal(
        'I couldn’t connect to OpenAI. You can still use chat and My notes.',
      )
    }
  }
  async end(space: string, v: Viewer, id: string) {
    await this.client.end(identity(space, v), id)
  }
  close() {
    return this.client.close()
  }
}
