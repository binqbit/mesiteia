import {
  advanceLanguage,
  playbackLanguage,
  languageName,
  switchOnly,
} from '../../libs/assistant/language'
import { localReply } from '../../libs/common/reply-language'
import { localGuidance } from '../../libs/assistant/conversation'
import { observe, roster } from '../../libs/assistant/scheduling'
import { forgetPersonal } from '../../libs/database/personal'
import { captureChat } from '../../libs/database/chat'
import { personalContext, periodReply } from '../../libs/assistant/context'
import { colleagueMessage, contact } from '../../libs/assistant/colleagues'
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
  withdrawByRequest,
  Refusal,
  view,
} from '../../libs/assistant/workspace'
import { invalidate, newSpace, type Viewer } from '../../libs/assistant/standup'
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
  | { kind: 'voice'; allocation: Allocation; sdp: string; language?: string }

export class Commands {
  private readonly calls?: Calls
  constructor(
    readonly db: Database,
    private readonly config?: Funding,
    private readonly transport: typeof fetch = fetch,
  ) {
    if (config?.voice) this.calls = new Calls(db, config)
  }
  get voiceEnabled() {
    return !!this.calls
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
    siteOwner?: string,
  ): Promise<Result> {
    const lastLanguage =
      a?.type === 'end' ? await this.calls?.end(space, v, a.id) : undefined
    const dialogue =
      a?.type === 'message' ? advanceLanguage(a.language, a.text) : undefined
    const next = await this.prepare(
      space,
      v,
      a,
      payerId,
      dialogue?.language,
      siteOwner,
    )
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
        const call = await this.calls!.open(
          next.allocation,
          v,
          next.sdp,
          next.language,
        )
        const state = await this.db.tx(async (q) =>
          view(await lockSpace(q, space, v.mode, Date.now()), v, Date.now()),
        )
        result = { state, call }
        break
      }
    }
    await this.db.tx(async (q) => {
      const at = Date.now()
      const s = await lockSpace(q, space, v.mode, at)
      result.state = view(s, v, at)
      result.state.context = await personalContext(
        q,
        space,
        s,
        result.state,
        at,
      )
      if (a?.type === 'context')
        result.context = await personalContext(
          q,
          space,
          s,
          result.state,
          at,
          a.day,
        )
      const tasks = await listTasks(q, space, v.role)
      const recent = await history(q, space, v.role)
      if (tasks.length) result.state.tasks = tasks
      if (recent.length) result.state.history = recent
    })
    if (lastLanguage) result.language = { language: lastLanguage }
    if (a?.type === 'message' && dialogue) {
      result.language = dialogue
      if (result.reply && next.kind === 'local')
        result.reply = localReply(result.reply, dialogue.language)
      // Playback may be a translation. Never use it as evidence about the speaker.
      if (a.source === 'voice' && result.reply)
        result.spokenLanguage = playbackLanguage(
          result.reply,
          dialogue.language,
        )
    }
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
    if (low) result.state.allowanceLow = true
  }
  private async prepare(
    space: string,
    v: Viewer,
    a: Command | undefined,
    payerId: string,
    language?: string,
    siteOwner?: string,
  ): Promise<Prepared> {
    return this.db.tx(async (q) => {
      const s = await lockSpace(q, space, v.mode, Date.now())
      if (!Object.hasOwn(v.names, v.role))
        throw new Refusal('Unknown workspace member.')
      const at = Date.now()
      const joined = roster(s, v.names)
      // The default space starts with standups enabled. A personal notebook
      // has no team and must never enter the worker's standup schedule.
      const disableStandup = v.privateOnly && s.scheduled[v.role]
      if (disableStandup) {
        s.scheduled[v.role] = false
        delete s.nextRun
      }
      const binding =
        v.mode === 'LIVE' &&
        siteOwner &&
        v.issues.length > 0 &&
        !s.siteOwners?.[v.role]
      if (binding) {
        s.siteOwners ??= {}
        s.siteOwners[v.role] = siteOwner
      }
      if (siteOwner && siteOwner !== s.siteOwners?.[v.role])
        throw new Refusal('This personal workspace is unavailable.')
      if (joined) {
        for (const list of Object.values(s.notes))
          for (const note of list) {
            if (v.mode !== 'LIVE' && note.automatic) continue
            delete note.sharedUntil
            delete note.automatic
          }
        invalidate(s)
      }
      if (joined || binding || disableStandup) await persist(q, space, s)
      const state = view(s, v, at)
      if (!a || a.type === 'switch' || a.type === 'end' || a.type === 'context')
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
      if (a.type === 'forgetPersonal') {
        if (!siteOwner || !(await forgetPersonal(q, siteOwner, a.id)))
          throw new Refusal('This personal memory is unavailable.')
        return { kind: 'local', result: { state } }
      }
      if (a.type === 'forgetChat') {
        await q(
          'DELETE FROM chat_memories WHERE space=$1 AND role=$2 AND id=$3',
          [space, v.role, a.id],
        )
        return { kind: 'local', result: { state } }
      }
      if (a.type === 'deleteConversation') {
        const deleted = await q(
          'DELETE FROM call_summaries WHERE space=$1 AND role=$2 AND id=$3 RETURNING id',
          [space, v.role, a.id],
        )
        if (deleted.length && s.notes[v.role].some((n) => n.id === a.id)) {
          control(s, v, { type: 'forget', id: a.id }, at)
          await persist(q, space, s)
        }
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
        await q('DELETE FROM chat_memories WHERE space=$1', [space])
        await q('DELETE FROM memory_periods WHERE space=$1', [space])
        await q('DELETE FROM call_summaries WHERE space=$1', [space])
        const fresh = newSpace(at, v.mode)
        roster(fresh, v.names)
        await persist(q, space, fresh)
        return { kind: 'local', result: { state: view(fresh, v, at) } }
      }
      if (a.type === 'timeZone') {
        observe(s, v.role, at, payerId, 'zone', a.timeZone)
        await persist(q, space, s)
        return { kind: 'local', result: { state } }
      }
      if (a.type !== 'schedule') observe(s, v.role, at, payerId, 'activity')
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
        await persist(q, space, s)
        return { kind: 'voice', allocation, sdp: a.sdp, language: a.language }
      }
      if (a.type === 'message') {
        const withdrawal = withdrawByRequest(s, v.role, a.text, at)
        if (withdrawal) {
          await persist(q, space, s)
          return {
            kind: 'local',
            result: { state: view(s, v, at), ...withdrawal },
          }
        }
      }
      const exchange =
        a.type === 'colleague'
          ? contact(s, v, a.request, at)
          : a.type === 'message' && !v.privateOnly && !a.excerpt
            ? colleagueMessage(s, v, a.text, at)
            : undefined
      if (exchange) {
        await persist(q, space, s)
        return {
          kind: 'local',
          result: {
            state,
            reply: exchange.reply,
            exchangeId: exchange.exchange?.id,
          },
        }
      }
      if (a.type === 'message' && !a.excerpt) {
        const requested = switchOnly(a.text)
        if (requested && ['uk', 'ru', 'en'].includes(requested)) {
          await persist(q, space, s)
          return {
            kind: 'local',
            result: {
              state,
              languageChangedOnly: true,
              reply: 'I’ll continue in ' + languageName(requested) + '.',
            },
          }
        }
        const context = await personalContext(q, space, s, state, at)
        const reply = periodReply(a.text, context, !!a.previous)
        if (reply) {
          await persist(q, space, s)
          return { kind: 'local', result: { state, reply } }
        }
      }
      if (a.type === 'message' && a.useOpenAI && this.config?.chat) {
        const command = privacyCommand(s, v, a.text, at, a.source, !!a.previous)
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
          const memory = await textMemory(q, space, state, s, at)
          const context = contextVersion(
            space,
            state,
            memory,
            s.withdrawals?.[v.role],
          )
          const request = prepareText(
            state,
            a,
            available < this.config.person / 5,
            context,
            memory,
            language,
          )
          if (available >= request.reserve) {
            await reserve(q, allocation, at, available, request.reserve)
            await persist(q, space, s)
            return {
              kind: 'text',
              turn: {
                allocation,
                viewer: v,
                action: a,
                language,
                body: request.body,
                context,
              },
            }
          }
        }
      }
      const { job, ...change } = control(s, v, a, at)
      if (a.type === 'schedule') observe(s, v.role, at, payerId, 'schedule')
      if (
        a.type === 'message' &&
        !change.noteId &&
        change.reply !== localGuidance &&
        !/^(?:please )?(?:forget|delete|remove|share|publish|tell the team)\b/i.test(
          a.text,
        )
      )
        await captureChat(q, space, v.role, at, a)
      await persist(q, space, s, job)
      return { kind: 'local', result: { state: view(s, v, at), ...change } }
    })
  }
}
