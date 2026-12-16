import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { openDatabase, migrate } from '../../libs/database/store'
import { sampleViewer } from '../../libs/assistant/standup'
import { Commands } from './commands'
import { http } from './http'

const headers = { 'X-Mesiteia': '1', 'Content-Type': 'application/json' }
const cookieOf = (response: Response) =>
  response.headers.get('set-cookie')!.split(';')[0]

async function listen(
  t: TestContext,
  commands: Commands,
  mode: 'TEST' | 'LIVE',
) {
  const app = await http(commands, mode)
  await app.listen(0, '127.0.0.1')
  t.after(() => app.close())
  const base = await app.getUrl()
  return {
    base,
    session(method: string, cookie = '', body?: unknown) {
      return fetch(base + '/api/session', {
        method,
        headers: { ...headers, cookie },
        body: JSON.stringify(body),
      })
    },
    state(cookie = '', workspace = 'alder') {
      return fetch(base + '/api/state', {
        headers: { ...headers, cookie, 'X-Mesiteia-Workspace': workspace },
      })
    },
    send(cookie: string, workspace: string, action: unknown, role?: string) {
      return fetch(base + '/api/action', {
        method: 'POST',
        headers: {
          ...headers,
          cookie,
          'X-Mesiteia-Workspace': workspace,
          ...(role ? { 'X-Mesiteia-Role': role } : {}),
        },
        body: JSON.stringify(action),
      })
    },
  }
}

test('guest sessions keep workspace and role changes separate from Jira', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const commands = new Commands(db)
  const { base, session, state, send } = await listen(t, commands, 'TEST')

  await t.test('sign-in is explicit and limited to local origins', async () => {
    assert.equal((await fetch(base + '/api/session')).status, 403)
    assert.equal((await fetch(base + '/api/state')).status, 403)
    const foreign = await fetch(base + '/api/session', {
      method: 'POST',
      headers: { ...headers, origin: 'https://example.com' },
      body: JSON.stringify({ workspace: 'alder' }),
    })
    assert.equal(foreign.status, 403)
    const guest = await session('GET')
    assert.deepEqual(await guest.json(), { workspace: null })
    assert.equal(guest.headers.has('set-cookie'), false)
    assert.equal((await state()).status, 401)
    assert.equal((await send('', 'alder', {})).status, 401)
    for (const invalid of [
      {},
      { workspace: 'demo' },
      { workspace: 'alder', role: 'sam' },
    ]) {
      const result = await session('POST', '', invalid)
      assert.equal(result.status, 422)
      assert.equal(result.headers.has('set-cookie'), false)
    }
  })

  await t.test(
    'Alder keeps its data, duplicate protection and private role boundaries',
    async () => {
      await commands.execute('demo', sampleViewer('maya', 'TEST'), {
        type: 'save',
        text: 'Data before the upgrade',
        requestId: crypto.randomUUID(),
      })
      const login = await session('POST', '', { workspace: 'alder' })
      assert.deepEqual(await login.json(), { workspace: 'alder' })
      assert.match(
        login.headers.get('set-cookie')!,
        /Path=\/api;.*HttpOnly; SameSite=Strict/,
      )
      const cookie = cookieOf(login)
      assert.deepEqual(await (await session('GET', cookie)).json(), {
        workspace: 'alder',
      })
      const initial = (await (await state(cookie)).json()).state
      assert.equal(initial.role, 'maya')
      assert.equal(initial.project, 'Alder')
      assert.equal(initial.issues[0].key, 'ALD-42')
      assert.equal(initial.notes[0].text, 'Data before the upgrade')
      assert.equal((await send(cookie, 'alder', { type: 'reset' })).status, 422)
      const save = {
        type: 'save',
        requestId: crypto.randomUUID(),
        text: 'Alder private detail',
      }
      assert.equal(
        (await send(cookie, 'alder', { ...save, role: 'sam' })).status,
        422,
      )
      assert.equal((await send(cookie, 'alder', save, 'sam')).status, 401)
      assert.equal((await send(cookie, 'birch', save)).status, 401)
      assert.equal(
        (await fetch(base + '/api/state', { headers: { ...headers, cookie } }))
          .status,
        401,
      )
      const replies = await Promise.all([
        send(cookie, 'alder', save, 'maya'),
        send(cookie, 'alder', save),
      ])
      for (const response of replies) assert.equal(response.status, 200)
      const {
        state: { notes },
      } = await (await state(cookie)).json()
      assert.equal(notes.length, 3)
      const switched = await send(cookie, 'alder', {
        type: 'switch',
        role: 'sam',
        requestId: crypto.randomUUID(),
      })
      assert.doesNotMatch(
        await switched.text(),
        /private detail|before the upgrade/,
      )
      assert.notEqual(cookieOf(switched), cookie)
      assert.equal((await send(cookie, 'alder', save)).status, 401)
      const sam = cookieOf(switched)
      assert.equal((await send(sam, 'alder', save, 'maya')).status, 401)
      assert.equal((await session('DELETE', sam)).status, 200)
    },
  )

  await t.test(
    'switching workspaces preserves the role and isolates notes, schedules, plans and reset',
    async () => {
      const first = cookieOf(await session('POST', '', { workspace: 'alder' }))
      const alder = cookieOf(
        await send(first, 'alder', {
          type: 'switch',
          role: 'sam',
          requestId: crypto.randomUUID(),
        }),
      )
      const created = await send(alder, 'alder', {
        type: 'standup',
        requestId: crypto.randomUUID(),
      })
      assert.equal((await created.json()).state.standups.length, 1)
      const scheduled = await send(alder, 'alder', {
        type: 'schedule',
        enabled: false,
        requestId: crypto.randomUUID(),
      })
      assert.equal((await scheduled.json()).state.scheduled, false)
      const id = crypto.randomUUID()
      await send(alder, 'alder', {
        type: 'save',
        text: 'Only Alder',
        requestId: id,
      })
      const birch = cookieOf(
        await session('POST', alder, { workspace: 'birch' }),
      )
      assert.notEqual(birch, alder)
      assert.equal((await state(alder)).status, 401)
      assert.equal((await state(birch, 'alder')).status, 401)
      const project = (await (await state(birch, 'birch')).json()).state
      assert.equal(project.role, 'sam')
      assert.equal(project.project, 'Birch')
      assert.equal(project.scheduled, true)
      assert.deepEqual(project.standups, [])
      assert.equal(project.notes.length, 1)
      assert.equal(project.issues.length, 4)
      for (const issue of project.issues) assert.match(issue.key, /^BIR-/)
      const saved = await send(birch, 'birch', {
        type: 'save',
        text: 'Only Birch',
        requestId: id,
      })
      assert.equal((await saved.json()).state.notes[0].text, 'Only Birch')
      const reset = await send(birch, 'birch', {
        type: 'reset',
        requestId: crypto.randomUUID(),
      })
      assert.equal((await reset.json()).state.role, 'maya')
      const returned = cookieOf(
        await session('POST', cookieOf(reset), { workspace: 'alder' }),
      )
      const original = await send(returned, 'alder', {
        type: 'switch',
        role: 'sam',
        requestId: crypto.randomUUID(),
      })
      const stillAlder = (await original.json()).state
      assert.equal(stillAlder.notes[0].text, 'Only Alder')
      assert.equal(stillAlder.standups.length, 1)
      assert.equal(stillAlder.scheduled, false)
      const sam = cookieOf(original)
      const logout = await session('DELETE', sam)
      assert.deepEqual(await logout.json(), { workspace: null })
      assert.match(logout.headers.get('set-cookie')!, /^mesiteia=;/)
      assert.equal((await state(sam)).status, 401)
      const newGuest = cookieOf(
        await session('POST', sam, { workspace: 'birch' }),
      )
      assert.equal(
        (await (await state(newGuest, 'birch')).json()).state.role,
        'maya',
      )
      assert.deepEqual(await (await session('GET', sam)).json(), {
        workspace: null,
      })
    },
  )

  await t.test(
    'LIVE never accepts guest endpoints or unsigned commands',
    async () => {
      assert.equal(
        (await fetch(base + '/forge/commands', { method: 'POST' })).status,
        403,
      )
      const live = await listen(t, commands, 'LIVE')
      assert.equal((await live.state()).status, 403)
      for (const method of ['GET', 'POST', 'DELETE'])
        assert.equal((await live.session(method)).status, 403)
      assert.equal(
        (
          await fetch(live.base + '/forge/commands', {
            method: 'POST',
            headers,
            body: '{}',
          })
        ).status,
        403,
      )
    },
  )
})

test('session changes close paid calls and suppress late call answers', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const commands = new Commands(db)
  const closed: string[] = []
  const execute = commands.execute.bind(commands)
  let release!: () => void
  let opening!: () => void
  const start = new Promise<void>((resolve) => {
    opening = resolve
  })
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  commands.endCall = async (space, viewer, id) => {
    closed.push([space, viewer.role, id].join('/'))
  }
  commands.execute = async (space, viewer, action) => {
    if (action?.type !== 'call') return execute(space, viewer, action)
    if (action.sdp === 'delayed') {
      opening()
      await wait
    }
    return {
      ...(await execute(space, viewer)),
      call: { id: action.sdp, sdp: 'answer', seconds: 30 },
    }
  }
  const { session, send } = await listen(t, commands, 'TEST')
  const call = (cookie: string, workspace: string, sdp: string) =>
    send(cookie, workspace, {
      type: 'call',
      sdp,
      requestId: crypto.randomUUID(),
    })
  const alder = cookieOf(await session('POST', '', { workspace: 'alder' }))
  assert.equal((await call(alder, 'alder', 'one')).status, 200)
  const birch = cookieOf(await session('POST', alder, { workspace: 'birch' }))
  assert.deepEqual(closed, ['demo/maya/one'])
  assert.equal((await call(birch, 'birch', 'two')).status, 200)
  const sam = cookieOf(
    await send(birch, 'birch', {
      type: 'switch',
      role: 'sam',
      requestId: crypto.randomUUID(),
    }),
  )
  assert.equal((await call(sam, 'birch', 'three')).status, 200)
  await session('DELETE', sam)
  const guest = cookieOf(await session('POST', '', { workspace: 'alder' }))
  const result = call(guest, 'alder', 'delayed')
  try {
    await Promise.race([
      start,
      result.then(() => assert.fail('The request never opened a call.')),
    ])
    assert.equal((await session('DELETE', guest)).status, 200)
  } finally {
    release()
  }
  assert.equal((await result).status, 401)
  assert.deepEqual(closed, [
    'demo/maya/one',
    'demo:birch/maya/two',
    'demo:birch/sam/three',
    'demo/maya/delayed',
  ])
})

test('desktop HTTP requires a per-launch secret even for local callers with valid guest cookies', async (t) => {
  const db = await openDatabase('memory://')
  await migrate(db, 'DEMO')
  const commands = new Commands(db)
  const desktopToken = crypto.randomUUID()
  const app = await http(commands, 'DEMO', undefined, { desktopToken })
  await app.listen(0, '127.0.0.1')
  t.after(async () => {
    await app.close()
    await commands.close()
    await db.close()
  })
  const origin = await app.getUrl()
  const session = await fetch(origin + '/api/session', {
    method: 'POST',
    headers: { ...headers, 'x-mesiteia-desktop': desktopToken },
    body: JSON.stringify({ workspace: 'alder' }),
  })
  assert.equal(session.status, 200)
  const cookie = cookieOf(session)
  for (const path of ['/', '/api/health', '/api/session', '/api/state']) {
    const response = await fetch(origin + path, {
      headers: { ...headers, cookie, 'X-Mesiteia-Workspace': 'alder' },
    })
    assert.equal(response.status, 403)
    assert.doesNotMatch(await response.text(), /alder|notebook|Alder/)
  }
  assert.equal(
    (
      await fetch(origin + '/api/session', {
        headers: { ...headers, cookie, 'x-mesiteia-desktop': 'stale' },
      })
    ).status,
    403,
  )
})
