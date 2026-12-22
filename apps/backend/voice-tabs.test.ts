import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID, createHash } from 'node:crypto'
import { migrate, openDatabase } from '../../libs/database/store'
import { Commands } from './commands'
import { http } from './http'
import type { ForgeRequest } from './forge'
import { readRemoteResponse } from '../forge/src/bridge'

const origin = 'https://calls.example.org'

test('a verified LIVE handoff admits one audio offer and only controls for its call', async (t) => {
  const db = await openDatabase('memory://')
  await migrate(db, 'LIVE')
  const commands = new Commands(db, {
    voice: true,
    chat: false,
    key: 'not-used',
    daily: 1000000,
    fund: 2000000,
    person: 1000000,
    standup: 50000,
  })
  const id = randomUUID()
  const call = { id, sdp: 'answer', seconds: 45, controls: true }
  const execute = t.mock.method(commands, 'execute', async () => ({
    state: { notes: ['must never reach the voice page'] },
    call: { ...call, extra: 'confidential' },
  }))
  const controls = t.mock.method(commands, 'readControls', () => [
    { seq: 1, action: 'quiet' },
  ])
  const end = t.mock.method(commands, 'endCall', async () => {})
  const signed: ForgeRequest = {
    installationId: 'installation',
    cloudId: 'site',
    actor: 'owner',
    role: 'maya',
    bindingId: 'pair',
    issuedAt: Date.now(),
    nonce: randomUUID(),
    method: 'POST',
    path: '/api/voice-link',
    names: { maya: 'Alex', sam: 'Dana' },
    body: { language: 'uk' },
    issues: [
      { key: 'SW-1', kind: 'search', summary: 'Search', status: 'In Progress' },
      {
        key: 'SW-2',
        kind: 'adapter',
        summary: 'Adapter',
        status: 'In Progress',
      },
    ],
  }
  let allowed = true
  const api = await http(
    commands,
    'LIVE',
    async (_, bearer) => {
      if (bearer !== 'Bearer fake-fit') throw Error()
      return {
        ...signed,
        nonce: randomUUID(),
        issues: allowed ? signed.issues : [],
      }
    },
    { voiceOrigin: origin },
  )
  await api.listen(0, '127.0.0.1')
  t.after(async () => {
    await api.close()
    await commands.close()
    await db.close()
  })
  const server = await api.getUrl()
  const post = (path: string, token: string, body: object, from = origin) =>
    fetch(server + path, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: {
        'Content-Type': 'application/json',
        authorization: 'Bearer ' + token,
        origin: from,
      },
    })
  const link = () => post('/forge/commands', 'fake-fit', {})
  const grant = async () => {
    const result = await readRemoteResponse(await link())
    assert.ok('voiceLink' in result && typeof result.voiceLink === 'string')
    assert.equal(new URL(result.voiceLink).origin, origin)
    return new URL(result.voiceLink).hash.slice(1)
  }
  allowed = false
  assert.equal((await link()).status, 422)
  allowed = true
  const token = await grant()
  const start = (ticket: string) =>
    post('/voice/start', ticket, { sdp: 'offer' })
  assert.equal(
    (
      await post(
        '/voice/start',
        token,
        { sdp: 'offer' },
        'https://wrong.example.org',
      )
    ).status,
    403,
  )
  assert.equal(
    (await post('/voice/start', token, { sdp: 'offer', role: 'sam' })).status,
    422,
  )
  assert.equal((await post('/voice/end', token, { id })).status, 403)
  assert.equal((await post('/forge/commands', token, {})).status, 403)
  assert.equal((await post('/api/action', token, {})).status, 403)
  assert.equal(execute.mock.callCount(), 0)
  const replies = await Promise.all([start(token), start(token)])
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 403])
  assert.equal(execute.mock.callCount(), 1)
  const [space, viewer, command, payer] = execute.mock.calls[0].arguments
  assert.ok(viewer)
  assert.equal(viewer.role, 'maya')
  assert.equal(command?.type, 'call')
  if (command?.type === 'call') assert.equal(command.language, 'uk')
  assert.equal(payer, createHash('sha256').update('owner').digest('hex'))
  const result = await replies.find((r) => r.ok)!.json()
  assert.match(result.token, /^[\w-]{43}$/)
  assert.notEqual(result.token, token)
  assert.deepEqual(result, { call, token: result.token })
  assert.equal((await start(result.token)).status, 403)
  const poll = (callId: string) =>
    post('/voice/controls', result.token, { id: callId, after: 0 })
  assert.equal((await poll(randomUUID())).status, 403)
  assert.equal(
    (await post('/voice/end', result.token, { id: randomUUID() })).status,
    403,
  )
  assert.deepEqual(await (await poll(id)).json(), {
    controls: [{ seq: 1, action: 'quiet' }],
  })
  assert.deepEqual(controls.mock.calls[0].arguments, [space, 'maya', id, 0])
  assert.deepEqual(
    await (await post('/voice/end', result.token, { id })).json(),
    { ended: true },
  )
  assert.deepEqual(end.mock.calls[0].arguments, [space, viewer, id])
  assert.equal((await poll(id)).status, 403)
  assert.equal((await post('/voice/end', result.token, { id })).status, 403)
  const stale = await grant()
  const future = Date.now() + 46000
  const clock = t.mock.method(Date, 'now', () => future)
  assert.equal((await start(stale)).status, 403)
  clock.mock.restore()
  assert.equal(execute.mock.callCount(), 1)
  signed.privateOnly = true
  signed.bindingId = 'personal'
  signed.names = { maya: 'You' }
  // A mixed handoff/private scope must never receive a tab.
  assert.equal((await link()).status, 422)
  allowed = false
  const personal = await grant()
  assert.equal((await start(personal)).status, 200)
  assert.equal((await start(personal)).status, 403)
  const [newSpace, privateViewer] = execute.mock.calls[1].arguments
  assert.notEqual(newSpace, space)
  assert.ok(privateViewer)
  assert.equal(privateViewer.privateOnly, true)
  assert.deepEqual(privateViewer.issues, [])
})
