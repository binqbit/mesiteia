import {
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Module,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
  type RawBodyRequest,
} from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import type { Request, Response, NextFunction } from 'express'
import { Refusal } from '../../libs/assistant/workspace'
import { DemoSessions } from './sessions'
import { claim, type Mode } from '../../libs/database/store'
import { verifyForge } from './forge'
import { VoiceTabs } from './voice-tabs'
import { Commands } from './commands'
import { parseCommand, parseControlRead } from './validation'

export async function http(
  commands: Commands,
  m: Mode,
  authenticate = verifyForge,
  options: {
    desktopToken?: string
    assets?: string
    voiceOrigin?: string
  } = {},
) {
  const {
    desktopToken,
    assets,
    voiceOrigin = process.env.MESITEIA_API_ORIGIN,
  } = options
  const tabs =
    m === 'LIVE' && voiceOrigin && commands.voiceEnabled
      ? new VoiceTabs(voiceOrigin, commands)
      : undefined
  function voice(req: Request, operation: 'start' | 'controls' | 'end') {
    if (!tabs) throw new ForbiddenException()
    return safe(() => tabs.request(req, operation))
  }
  const sessions = m === 'LIVE' ? undefined : new DemoSessions(commands, m)
  function local(req: Request) {
    if (!sessions) throw new ForbiddenException()
    sessions.checkOrigin(req)
    return sessions
  }
  async function safe<T>(op: () => T | Promise<T>) {
    try {
      return await op()
    } catch (err) {
      if (err instanceof Refusal)
        throw new UnprocessableEntityException(err.message)
      if (
        err instanceof ForbiddenException ||
        err instanceof UnauthorizedException ||
        err instanceof UnprocessableEntityException
      )
        throw err
      throw new ServiceUnavailableException(
        'Workspace unavailable. Check the server and retry.',
      )
    }
  }
  @Controller()
  class Api {
    @Get('api/health')
    async health() {
      const [worker] = await commands.db.tx((q) =>
        q('SELECT id FROM heartbeat WHERE seen>$1', [Date.now() - 15000]),
      )
      if (!worker) throw new ServiceUnavailableException()
      return { ready: true }
    }
    @Get('api/session')
    session(@Req() req: Request) {
      return local(req).status(req)
    }
    @Post('api/session')
    @HttpCode(200)
    signIn(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
      return safe(() => local(req).signIn(req, res))
    }
    @Delete('api/session')
    signOut(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
      return safe(() => local(req).signOut(req, res))
    }
    @Get('api/state')
    state(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
      return safe(() => local(req).workspaceRequest(req, res))
    }
    @Post('api/call-controls')
    @HttpCode(200)
    controls(@Req() req: Request) {
      return safe(() => local(req).readControls(req))
    }
    @Post('api/action')
    @HttpCode(200)
    action(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
      return safe(() => local(req).workspaceRequest(req, res))
    }
    @Post('voice/start')
    @HttpCode(200)
    start(@Req() req: Request) {
      return voice(req, 'start')
    }
    @Post('voice/controls')
    @HttpCode(200)
    playback(@Req() req: Request) {
      return voice(req, 'controls')
    }
    @Post('voice/end')
    @HttpCode(200)
    end(@Req() req: Request) {
      return voice(req, 'end')
    }
    @Post('forge/commands')
    @HttpCode(200)
    async forge(@Req() req: RawBodyRequest<Request>) {
      if (m !== 'LIVE' || !req.rawBody) throw new ForbiddenException()
      const input = await authenticate(
        req.rawBody,
        req.get('authorization') ?? '',
        req.get('x-mesiteia-signature') ?? '',
      ).catch(() => {
        throw new ForbiddenException()
      })
      const space = createHash('sha256')
        .update(
          JSON.stringify([
            input.installationId,
            input.cloudId,
            input.bindingId,
          ]),
        )
        .digest('hex')
      return safe(async () => {
        if (
          !(await commands.db.tx((q) =>
            claim(q, space, 'nonce/' + input.nonce, Date.now() + 120000),
          ))
        )
          throw new ForbiddenException()
        if (input.path === '/api/call-controls') {
          const { id, after } = parseControlRead(input.body)
          return {
            controls: commands.readControls(space, input.role, id, after),
          }
        }
        const v = {
          project: input.privateOnly
            ? 'Private'
            : input.issues[0]?.key.split('-')[0] ?? 'Jira',
          privateOnly: input.privateOnly,
          role: input.role,
          issues: input.issues,
          names: input.names,
          mode: m,
        }
        const payerId = createHash('sha256').update(input.actor).digest('hex')
        if (input.path === '/api/voice-link') {
          if (!tabs)
            throw new Refusal(
              'Calls in a separate tab are unavailable. Use chat in Jira.',
            )
          return tabs.link({ space, viewer: v, payerId }, input.body)
        }
        const action =
          input.method === 'POST' ? parseCommand(input.body) : undefined
        if (action && ['switch', 'reset', 'check'].includes(action.type))
          throw new ForbiddenException()
        // Bind continuity to the verified installation and caller. Rehearsing
        // two roles as one user must never join their separate notebooks.
        const solo = input.handoff && input.handoff.maya === input.handoff.sam
        const siteOwner =
          solo || !input.issues.length
            ? undefined
            : createHash('sha256')
                .update(
                  JSON.stringify([
                    input.installationId,
                    input.cloudId,
                    input.actor,
                  ]),
                )
                .digest('hex')
        return commands.execute(space, v, action, payerId, siteOwner)
      })
    }
  }
  @Module({ controllers: [Api] })
  class AppModule {}
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
    logger: false,
    abortOnError: false,
  })
  app.disable('x-powered-by')
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.set('Cache-Control', 'no-store')
    // A desktop database is private to this application instance. A normal
    // browser or a second local process cannot use its guest session routes.
    if (desktopToken && req.get('x-mesiteia-desktop') !== desktopToken) {
      res.sendStatus(403)
      return
    }
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('Referrer-Policy', 'no-referrer')
    res.set(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'",
    )
    next()
  })
  app.useBodyParser('json', { limit: '128kb' })
  if (m !== 'LIVE') app.useStaticAssets(assets ?? resolve('apps/web/dist'))
  if (tabs) app.useStaticAssets(resolve('apps/web/dist'), { prefix: '/voice/' })
  return app
}
