import { ForbiddenException } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import type { Request, Response } from 'express'
import type { Action, Role } from '../../libs/common/contract'

// Local role selection is a demo control. LIVE never calls this adapter.
export class DemoSessions {
  private readonly sessions = new Map<string, { role: Role; expires: number }>()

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
  resolve(req: Request, res: Response, action?: Action): Role {
    const token = req.headers.cookie?.match(
      /(?:^|;\s*)mesiteia=([\da-f-]{36})(?:;|$)/,
    )?.[1]
    const session = token ? this.sessions.get(token) : undefined
    const valid = session && session.expires > Date.now()
    if (!valid && action)
      throw new ForbiddenException('Refresh the demo to continue.')
    if (valid && action?.type !== 'switch' && action?.type !== 'reset')
      return session.role

    if (token) this.sessions.delete(token)
    const fresh = randomUUID(),
      role = action?.type === 'switch' ? action.role : 'maya'
    if (this.sessions.size >= 2048)
      this.sessions.delete(this.sessions.keys().next().value!)
    this.sessions.set(fresh, { role, expires: Date.now() + 86400000 })
    res.cookie('mesiteia', fresh, {
      httpOnly: true,
      sameSite: 'strict',
      path: '/api',
      maxAge: 86400000,
    })
    return role
  }
}
