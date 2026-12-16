// Use only with an isolated MODE=TEST API. Never reset a real or demo workspace.
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'

const base = 'http://127.0.0.1:' + Number(process.env.PORT ?? 3180)
const read = async (path, options = {}) => {
  const response = await fetch(base + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    ...options,
  })
  assert.equal(
    response.ok,
    true,
    'Unexpected HTTP ' + response.status + ' for ' + path,
  )
  return response
}
const health = await read('/api/health')
assert.equal((await health.json()).ready, true)
const headers = { 'X-Mesiteia': '1', 'Content-Type': 'application/json' }
async function participant() {
  let cookie = ''
  let role = 'maya'
  let workspace = null
  async function choose(next) {
    const response = await read('/api/session', {
      method: next ? 'POST' : 'DELETE',
      headers: { ...headers, cookie },
      body: next ? JSON.stringify({ workspace: next }) : undefined,
    })
    assert.deepEqual(await response.json(), { workspace: next })
    workspace = next
    cookie = response.headers.get('set-cookie').split(';')[0]
  }
  async function send(action) {
    const response = await read(action ? '/api/action' : '/api/state', {
      method: action ? 'POST' : 'GET',
      headers: {
        ...headers,
        'X-Mesiteia-Workspace': workspace,
        'X-Mesiteia-Role': role,
        cookie,
      },
      body: action
        ? JSON.stringify({ requestId: crypto.randomUUID(), ...action })
        : undefined,
    })
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie
    const { state } = await response.json()
    assert.equal(state.mode, 'TEST', 'Use a dedicated TEST instance')
    role = state.role
    return state
  }
  await choose('alder')
  await send()
  return { choose, send }
}
const owner = await participant()
const integrator = await participant()
const maya = owner.send
const sam = integrator.send
await maya({ type: 'reset' })
assert.equal((await sam({ type: 'switch', role: 'sam' })).role, 'sam')
const message = {
  type: 'message',
  requestId: crypto.randomUUID(),
  text: 'Remember that I will be away Friday to go snowboarding.',
}
await Promise.all([maya(message), maya(message)])
const { notes } = await maya()
assert.equal(notes.length, 2)
assert.deepEqual(notes[0].preview, ['Unavailable on Friday.'])
await maya({ type: 'share', id: notes[0].id, hours: 1 })
async function standup() {
  const {
    standups: [{ id }],
  } = await sam({ type: 'standup' })
  for (let i = 0; i < 50; i++) {
    const state = await sam()
    assert.doesNotMatch(JSON.stringify(state), /snowboard/)
    const meeting = state.standups.find((m) => m.id === id)
    if (meeting?.status === 'ready') return meeting
    await pause(300)
  }
  throw Error('Worker did not finish standup')
}
const first = await standup()
assert.match(first.plan.title, /sample/)
assert.match(JSON.stringify(first.discussion), /Friday/)
await sam({
  type: 'decision',
  id: first.id,
  planId: first.plan.id,
  decision: 'accepted',
})
assert.equal((await sam()).standups[0].plan.decision, 'accepted')
assert.equal((await maya()).standups[0].plan.decision, 'proposed')
await maya({ type: 'withdraw', id: notes[0].id })
assert.equal((await sam()).standups[0].status, 'outdated')
const updated = await maya({
  type: 'save',
  id: notes[1].id,
  text: 'The response format is stable. The cursor will change.',
})
await maya({ type: 'share', id: updated.notes[0].id, hours: 8 })
assert.match((await standup()).plan.title, /keyboard/)
await integrator.choose('birch')
const birch = await sam()
assert.equal(birch.role, 'sam')
assert.equal(birch.project, 'Birch')
assert.ok(birch.issues.every((issue) => issue.key.startsWith('BIR-')))
assert.ok(!birch.standups.some((meeting) => meeting.id === first.id))
await integrator.choose('alder')
assert.ok((await sam()).standups.some((meeting) => meeting.id === first.id))
await Promise.all([owner.choose(null), integrator.choose(null)])
console.log(
  'Verified TEST sign-in, isolated workspaces, duplicates, redaction, withdrawal, changed plan and sign-out.',
)
