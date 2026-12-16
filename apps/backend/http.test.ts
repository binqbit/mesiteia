import test from 'node:test'
import assert from 'node:assert/strict'
import { openDatabase, migrate } from '../../libs/database/store'
import { Commands } from './commands'
import { http } from './http'

test('browser origins, session rotation, concurrency, and mode isolation', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const commands = new Commands(db)
  const app = await http(commands, 'TEST')
  await app.listen(0, '127.0.0.1')
  t.after(() => app.close())
  const base = await app.getUrl()
  const headers = { 'X-Mesiteia': '1', 'Content-Type': 'application/json' }
  const state = base + '/api/state'
  assert.equal((await fetch(state)).status, 403)
  assert.equal(
    (
      await fetch(state, {
        headers: { ...headers, origin: 'http://example.com' },
      })
    ).status,
    403,
  )
  const open = await fetch(state, { headers })
  assert.equal(open.status, 200)
  const cookie = open.headers.get('set-cookie')!.split(';')[0]
  const send = (action: unknown) =>
    fetch(base + '/api/action', {
      method: 'POST',
      headers: { ...headers, cookie },
      body: JSON.stringify(action),
    })
  assert.equal((await send({ type: 'reset' })).status, 422)
  assert.equal(
    (
      await send({
        type: 'save',
        text: 'hello',
        requestId: crypto.randomUUID(),
        role: 'sam',
      })
    ).status,
    422,
  )
  const action = {
    type: 'save',
    requestId: crypto.randomUUID(),
    text: 'private detail',
  }
  await Promise.all([send(action), send(action)])
  const {
    state: { notes },
  } = await (await fetch(state, { headers: { ...headers, cookie } })).json()
  assert.equal(notes.length, 2)
  const switched = await send({
    type: 'switch',
    role: 'sam',
    requestId: crypto.randomUUID(),
  })
  assert.doesNotMatch(await switched.text(), /private detail/)
  assert.equal((await send(action)).status, 403)
  assert.equal(
    (await fetch(base + '/forge/commands', { method: 'POST' })).status,
    403,
  )
  const live = await http(commands, 'LIVE')
  await live.listen(0, '127.0.0.1')
  t.after(() => live.close())
  const liveBase = await live.getUrl()
  assert.equal((await fetch(liveBase + '/api/state', { headers })).status, 403)
  assert.equal(
    (
      await fetch(liveBase + '/forge/commands', {
        method: 'POST',
        headers,
        body: '{}',
      })
    ).status,
    403,
  )
})
