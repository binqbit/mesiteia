import { randomUUID } from 'node:crypto'
import { begin, finish, nextStandup } from '../assistant/standup'
import { lockSpace, persist, type Database, type Mode } from '../database/store'

export class Queue {
  constructor(
    private db: Database,
    private mode: Mode,
  ) {}
  async schedule(now: number) {
    await this.db.tx(async (q) => {
      const due = await q<{ id: string }>(
        'SELECT id FROM spaces WHERE due<=$1 LIMIT 20 FOR UPDATE SKIP LOCKED',
        [now],
      )
      for (const { id } of due) {
        const s = await lockSpace(q, id, this.mode, now)
        s.nextRun = nextStandup(now)
        await persist(q, id, s, begin(s, now))
      }
      await q('DELETE FROM receipts WHERE expires<$1', [now])
      await q(
        'UPDATE work SET completed=$1 WHERE completed IS NULL AND expires<=$1',
        [now],
      )
      await q('DELETE FROM work WHERE completed<$1', [now - 7 * 86400000])
    })
  }
  async heartbeat(at: number) {
    await this.db.tx((q) =>
      q(
        'INSERT INTO heartbeat VALUES (1,$1) ON CONFLICT(id) DO UPDATE SET seen=excluded.seen',
        [at],
      ),
    )
  }
  async relay(send: (id: string) => Promise<void>, now: number) {
    const lease = randomUUID()
    const jobs = await this.db.tx((q) =>
      q<{ id: string }>(
        `WITH candidates AS
    (SELECT id FROM work WHERE completed IS NULL AND expires>$1 AND available<=$1 ORDER BY available LIMIT 10 FOR UPDATE SKIP LOCKED), leased AS (
    UPDATE work SET lease=$2, available=$3 WHERE id IN (SELECT id FROM candidates) RETURNING id) SELECT id FROM leased`,
        [now, lease, now + 15000],
      ),
    )
    for (const { id } of jobs) {
      await send(id)
      // Redeliver even after broker acknowledgement if a consumer never completed the job.
      await this.db.tx((q) =>
        q(
          'UPDATE work SET lease=NULL, available=$3 WHERE id=$1 AND lease=$2 AND completed IS NULL',
          [id, lease, now + 30000],
        ),
      )
    }
  }
  async consume(id: string, at: number) {
    return this.db.tx(async (q) => {
      const [job] = await q<{ space: string }>(
        'SELECT space FROM work WHERE id=$1 AND completed IS NULL FOR UPDATE',
        [id],
      )
      if (!job) return false
      const s = await lockSpace(q, job.space, this.mode, at)
      const made = finish(s, id, at)
      if (made) await persist(q, job.space, s)
      await q('UPDATE work SET completed=$2 WHERE id=$1', [id, at])
      return made
    })
  }
}
export function loop(
  queue: Queue,
  send: (id: string) => Promise<void>,
  ready: () => boolean = () => true,
) {
  let stopped = false,
    timer: NodeJS.Timeout | undefined,
    task: Promise<void>
  let next = 0,
    heartbeat = 0
  async function run() {
    try {
      const now = Date.now()
      if (now >= next) {
        await queue.schedule(now)
        next = now + 15000
      }
      await queue.relay(send, now)
      if (ready() && now >= heartbeat) {
        await queue.heartbeat(now)
        heartbeat = now + 3000
      }
    } catch {
      console.error('Worker cycle interrupted. Retrying pending work.')
    }
    if (!stopped)
      timer = setTimeout(() => {
        task = run()
      }, 600)
  }
  task = run()
  return async () => {
    stopped = true
    clearTimeout(timer)
    await task
  }
}
