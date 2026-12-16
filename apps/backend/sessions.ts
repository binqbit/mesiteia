import {
  ForbiddenException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import type { Request, Response } from 'express'
import type { Role } from '../../libs/common/contract'
import {
  demoWorkspaces,
  type DemoSession,
  type DemoWorkspace,
} from '../../libs/common/workspaces'
import { sampleViewer } from '../../libs/assistant/standup'
import type { Commands } from './commands'
import { parseCommand, parseControlRead } from './validation'

// Keep the original Alder workspace intact across upgrades.
const spaces: Record<DemoWorkspace, string> = {
  alder: 'demo',
  birch: 'demo:birch',
}
const lifetime = 24 * 60 * 60 * 1000
const cookieOptions = {
  httpOnly: true,
  sameSite: 'strict',
  path: '/api',
} as const

type Session = {
  token: string
  workspace: (typeof demoWorkspaces)[number]
  role: Role
  expires: number
  callId?: string
}

function selectWorkspace(body: unknown) {
  if (
    body &&
    typeof body === 'object' &&
    'workspace' in body &&
    Object.keys(body).length === 1
  ) {
    const match = demoWorkspaces.find((item) => item.id === body.workspace)
    if (match) return match
  }
  throw new UnprocessableEntityException('Choose an available demo workspace.')
}

// Local role selection is a demo control. LIVE never creates this adapter.
export class DemoSessions {
  private readonly sessions = new Map<string, Session>()
  constructor(
    private readonly commands: Pick<Commands, 'execute' | 'endCall'> &
      Partial<Pick<Commands, 'readControls'>>,
    private readonly mode: 'DEMO' | 'TEST',
  ) {}

  checkOrigin(req: Request) {
    const { host = '', origin } = req.headers
    const site = req.get('sec-fetch-site')
    const local = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host)
    if (
      !local ||
      req.get('x-mesiteia') !== '1' ||
      (origin && origin !== 'http://' + host && origin !== 'https://' + host) ||
      (site && !['same-origin', 'none'].includes(site))
    )
      throw new ForbiddenException('Open the local demo directly.')
  }

  private current(req: Request): Session | undefined {
    const token = req.headers.cookie?.match(
      /(?:^|;\s*)mesiteia=([\da-f-]{36})(?:;|$)/,
    )?.[1]
    const session = token ? this.sessions.get(token) : undefined
    return session && session.expires > Date.now() ? session : undefined
  }

  private async revoke(session: Session) {
    if (!this.sessions.delete(session.token) || !session.callId) return
    const { workspace, role, callId } = session
    await this.commands.endCall(
      spaces[workspace.id],
      sampleViewer(role, this.mode, workspace),
      callId,
    )
  }

  private async rotate(
    res: Response,
    previous: Session | undefined,
    workspace: Session['workspace'],
    role: Role,
  ) {
    if (previous) await this.revoke(previous)
    while (this.sessions.size >= 2048)
      await this.revoke(this.sessions.values().next().value!)
    const token = randomUUID()
    this.sessions.set(token, {
      token,
      workspace,
      role,
      expires: Date.now() + lifetime,
    })
    res.cookie('mesiteia', token, { ...cookieOptions, maxAge: lifetime })
  }

  status(req: Request): DemoSession {
    return { workspace: this.current(req)?.workspace.id ?? null }
  }

  async signIn(req: Request, res: Response): Promise<DemoSession> {
    const workspace = selectWorkspace(req.body)
    const current = this.current(req)
    const role = current?.role ?? 'maya'
    const member = Object.hasOwn(
      sampleViewer(role, this.mode, workspace).names,
      role,
    )
    await this.rotate(res, current, workspace, member ? role : 'maya')
    return { workspace: workspace.id }
  }

  async signOut(req: Request, res: Response): Promise<DemoSession> {
    const session = this.current(req)
    res.clearCookie('mesiteia', cookieOptions)
    if (session) await this.revoke(session)
    return { workspace: null }
  }

  readControls(req: Request) {
    const { id, after } = parseControlRead(req.body)
    const session = this.current(req)
    if (
      !session ||
      session.callId !== id ||
      session.role !== req.get('x-mesiteia-role') ||
      session.workspace.id !== req.get('x-mesiteia-workspace')
    )
      throw new UnauthorizedException()
    return {
      controls:
        this.commands.readControls?.(
          spaces[session.workspace.id],
          session.role,
          id,
          after,
        ) ?? [],
    }
  }

  async workspaceRequest(req: Request, res: Response) {
    const session = this.current(req)
    const expectedRole = req.get('x-mesiteia-role')
    if (
      !session ||
      req.get('x-mesiteia-workspace') !== session.workspace.id ||
      (req.method === 'POST' &&
        expectedRole !== undefined &&
        expectedRole !== session.role)
    )
      throw new UnauthorizedException(
        'Open your current workspace to continue.',
      )

    const action = req.method === 'POST' ? parseCommand(req.body) : undefined
    const { workspace, role } = session
    const nextRole =
      action?.type === 'switch'
        ? action.role
        : action?.type === 'reset'
          ? 'maya'
          : role
    const viewer = sampleViewer(nextRole, this.mode, workspace)
    if (!Object.hasOwn(viewer.names, nextRole))
      throw new UnprocessableEntityException(
        'Choose a member of this workspace.',
      )
    const space = spaces[workspace.id]
    const result = await this.commands.execute(space, viewer, action)

    // Logout or a switch in another tab can race a provider response.
    if (this.current(req) !== session) {
      if (result.call)
        await this.commands.endCall(space, viewer, result.call.id)
      throw new UnauthorizedException('The previous session ended.')
    }
    if (result.call) session.callId = result.call.id
    if (action?.type === 'end' && session.callId === action.id)
      delete session.callId
    if (action?.type === 'switch' || action?.type === 'reset') {
      await this.rotate(res, session, workspace, nextRole)
    }
    return result
  }
}
