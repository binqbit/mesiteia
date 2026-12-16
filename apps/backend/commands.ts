import type { Result } from '../../libs/common/contract'
import { control, Refusal, view } from '../../libs/assistant/workspace'
import { newSpace, type Viewer } from '../../libs/assistant/standup'
import {
  claim,
  lockSpace,
  persist,
  type Database,
} from '../../libs/database/store'

import type { parseCommand } from './validation'
export class Commands {
  constructor(readonly db: Database) {}
  async execute(
    space: string,
    v: Viewer,
    a?: ReturnType<typeof parseCommand>,
  ): Promise<Result> {
    return this.db.tx(async (q) => {
      const s = await lockSpace(q, space, v.mode, Date.now())
      const at = Date.now()
      if (!a || a.type === 'switch') return { state: view(s, v, at) }
      if (!(await claim(q, space, v.role + '/' + a.requestId, at + 86400000)))
        return {
          state: view(s, v, at),
          reply: 'This request was already received. Check your latest notes.',
        }
      if (a.type === 'reset') {
        if (v.mode === 'LIVE') throw new Refusal('This command is unavailable.')
        const fresh = newSpace(at, v.mode)
        await persist(q, space, fresh)
        return { state: view(fresh, v, at) }
      }
      const { job, ...change } = control(s, v, a, at)
      await persist(q, space, s, job)
      return { state: view(s, v, at), ...change }
    })
  }
}
