import 'reflect-metadata'
import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'
import {
  mode,
  openDatabase,
  migrate,
  validate,
} from '../../libs/database/store'
import { startTasks } from '../../libs/jobs/task-worker'
import { startMemory } from '../../libs/jobs/memory-worker'
import { Queue, loop } from '../../libs/jobs/queue'
import { Commands } from './commands'
import { demoFunding, funding } from './ai/budget'
import { http } from './http'
import { validateLiveSettings } from './live-settings'

async function start() {
  const m = mode(),
    embedded = process.env.EMBEDDED === '1'
  if (embedded && m === 'LIVE') throw Error('Invalid mode')
  if (m === 'LIVE') {
    try {
      validateLiveSettings(process.env)
    } catch (error) {
      // The validator reports field names only. Never log the values.
      console.error(
        error instanceof Error ? error.message : 'Invalid LIVE settings.',
      )
      throw error
    }
  }
  const config =
    m === 'TEST'
      ? undefined
      : embedded
        ? demoFunding(process.env)
        : funding(process.env)
  if (config) {
    const features = [config.voice && 'voice', config.chat && 'chat']
      .filter(Boolean)
      .join(' and ')
    console.log('OpenAI ' + features + ' enabled. Usage may incur charges.')
  }
  const folder = resolve('.mesiteia', m.toLowerCase())
  if (embedded) mkdirSync(folder, { recursive: true, mode: 0o700 })
  const db = await openDatabase(embedded ? folder : undefined)
  if (embedded) await migrate(db, m)
  await validate(db, m)
  const commands = new Commands(db, config)
  const app = await http(commands, m)
  const queue = new Queue(db, m, config)
  const stop = embedded
    ? loop(queue, async (id) => {
        await queue.consume(id, Date.now())
      })
    : undefined
  const port = Number(process.env.PORT ?? 3000)
  const host = embedded ? '127.0.0.1' : (process.env.HOST ?? '127.0.0.1')
  await app.listen(port, host)
  console.log('Mesiteia ' + m + ' ready at http://' + host + ':' + port)
  const stopTasks =
    embedded && config?.voice ? startTasks(db, config) : undefined
  const stopMemory = embedded ? startMemory(db, config) : undefined
  const shutdown = async () => {
    await app.close()
    await Promise.all([commands.close(), stopTasks?.(), stopMemory?.()])
    await stop?.()
    await db.close()
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}
start().catch((error) => {
  console.error(
    'Mesiteia startup failed. Check AI settings, port, database and mode.',
    error?.code ?? error?.name,
  )
  process.exit(1)
})
