import { ForbiddenException } from '@nestjs/common'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { Request } from 'express'
import { z } from 'zod'
import { authorized, type Viewer } from '../../libs/assistant/standup'
import { Refusal } from '../../libs/assistant/workspace'
import type { Commands } from './commands'
import { parseCommand, parseControlRead, parseVoiceLink } from './validation'

type Scope = { space: string; viewer: Viewer; payerId: string }
type Grant = Scope & { language?: string }
type Active = Scope & { id: string }
type Entry = { expires: number; data: Grant | Active }

const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex')

// Calls and playback controls already live on the one API process. Lose all
// outstanding grants on a restart, and never store the bearer values themselves.
export class VoiceTabs {
  private readonly entries = new Map<string, Entry>()

  constructor(
    private readonly origin: string,
    private readonly commands: Pick<
      Commands,
      'execute' | 'endCall' | 'readControls'
    >,
  ) {
    if (!origin.startsWith('https://') || new URL(origin).origin !== origin)
      throw Error('Expected an HTTPS origin for the voice page')
  }

  private issue(data: Grant | Active, seconds: number) {
    const token = randomBytes(32).toString('base64url')
    const key = digest(token)
    this.entries.set(key, { data, expires: Date.now() + seconds * 1000 })
    setTimeout(() => this.entries.delete(key), seconds * 1000).unref()
    return token
  }

  link(scope: Scope, body: unknown) {
    const { viewer } = scope
    if (
      viewer.mode !== 'LIVE' ||
      (viewer.privateOnly ? viewer.issues.length !== 0 : !authorized(viewer))
    )
      throw new Refusal('Check access to the Jira handoff before calling.')
    const { language } = parseVoiceLink(body)
    const token = this.issue({ ...scope, language }, 45)
    return { voiceLink: this.origin + '/voice/#' + token }
  }

  async request(req: Request, operation: 'start' | 'controls' | 'end') {
    const token = /^Bearer ([\w-]{43})$/.exec(
      req.get('authorization') ?? '',
    )?.[1]
    if (
      !token ||
      req.get('origin') !== this.origin ||
      !req.is('application/json')
    )
      throw new ForbiddenException()
    const key = digest(token)
    const entry = this.entries.get(key)
    if (!entry || entry.expires <= Date.now()) throw new ForbiddenException()
    const scope = entry.data
    const { space, viewer, payerId } = scope
    if (operation === 'start') {
      if ('id' in scope) throw new ForbiddenException()
      const offer = z.strictObject({ sdp: z.string() }).safeParse(req.body)
      if (!offer.success) throw new Refusal('Invalid voice offer.')
      const action = parseCommand({
        type: 'call',
        requestId: randomUUID(),
        language: scope.language,
        sdp: offer.data.sdp,
      })
      // Consume before the first await. Retries cannot reserve more credit.
      this.entries.delete(key)
      const { call } = await this.commands.execute(
        space,
        viewer,
        action,
        payerId,
      )
      if (!call) throw new Refusal('Return to Jira to start a new call.')
      const { id, sdp, seconds, controls } = call
      return {
        call: { id, sdp, seconds, controls },
        token: this.issue({ space, viewer, payerId, id }, seconds + 30),
      }
    }
    if (!('id' in scope)) throw new ForbiddenException()
    if (operation === 'controls') {
      const { id, after } = parseControlRead(req.body)
      if (scope.id !== id) throw new ForbiddenException()
      return {
        controls: this.commands.readControls(space, viewer.role, id, after),
      }
    }
    const end = z.strictObject({ id: z.string() }).safeParse(req.body)
    if (!end.success || scope.id !== end.data.id) throw new ForbiddenException()
    this.entries.delete(key)
    await this.commands.endCall(space, viewer, scope.id)
    return { ended: true }
  }
}
