import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { readRemoteResponse, signCommand } from '../src/bridge'

const context = {
  installationId: 'installation',
  cloudId: 'site',
  actor: 'account2',
}
const config = {
  cloudId: 'site',
  maya: 'account1',
  sam: 'account2',
  search: 'DEV-1',
  adapter: 'DEV-2',
  filters: 'DEV-3',
  shortcut: 'DEV-4',
}
const state = { method: 'GET', path: '/api/state' }
const secret = randomBytes(32).toString('base64')

async function read(key: string, user?: string) {
  const api = key === config.search
  return {
    key,
    id: key,
    fields: {
      assignee: {
        accountId: api ? config.maya : config.sam,
        displayName: api ? 'Jamie' : 'Alex',
      },
      summary: user ? 'Other viewer text' : key,
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      description: 'confidential',
      issuelinks: [
        {
          id: 'link',
          type: { outward: 'blocks' },
          [api ? 'outwardIssue' : 'inwardIssue']: {
            id: api ? config.adapter : config.search,
          },
        },
      ],
    },
  }
}

test('read both views and strip all private fields before signing', async () => {
  const reads: string[] = []
  const { json, signature } = await signCommand(
    { ...state, actor: config.maya, issues: ['spoof'] },
    context,
    JSON.stringify(config),
    secret,
    async (key, user) => {
      reads.push([key, user].join('/'))
      return read(key, user)
    },
  )
  assert.deepEqual(reads.sort(), [
    'DEV-1/',
    'DEV-1/account1',
    'DEV-2/',
    'DEV-2/account1',
    'DEV-3/',
    'DEV-4/',
  ])
  assert.equal(
    signature,
    createHmac('sha256', Buffer.from(secret, 'base64'))
      .update('POST\n/forge/commands\n' + json)
      .digest('base64'),
  )
  assert.doesNotMatch(
    json,
    /confidential|Other viewer|spoof|account1|issuelinks/,
  )
  const cmd = JSON.parse(json)
  assert.equal(cmd.role, 'sam')
  assert.deepEqual(cmd.names, { maya: 'Jamie', sam: 'Alex' })
  assert.equal(cmd.issues.length, 4)
})

test('optional issues stay private and inaccessible alternatives are dropped', async () => {
  const run = async (actor: string) =>
    JSON.parse(
      (
        await signCommand(
          state,
          { ...context, actor },
          JSON.stringify(config),
          secret,
          async (key, user) => {
            if (key === config.filters) throw Error('Forbidden')
            return read(key, user)
          },
        )
      ).json,
    ).issues.map((i: { key: string }) => i.key)
  assert.deepEqual(await run(config.maya), ['DEV-1', 'DEV-2'])
  assert.deepEqual(await run(config.sam), ['DEV-1', 'DEV-2', 'DEV-4'])
})

test('exclude completed alternatives by Jira category while keeping both linked issues', async () => {
  for (const completed of [config.filters, config.shortcut]) {
    const { json } = await signCommand(
      state,
      context,
      JSON.stringify(config),
      secret,
      async (key, user) => {
        const item = await read(key, user)
        if (key === completed || key === config.search) {
          item.fields.status = {
            name: 'Shipped',
            statusCategory: { key: 'done' },
          }
        }
        return item
      },
    )
    const open = completed === config.filters ? config.shortcut : config.filters
    assert.deepEqual(
      JSON.parse(json).issues.map((issue: { key: string }) => issue.key),
      [config.search, config.adapter, open],
    )
  }
})

test('failed checks withhold the entire pair without blocking withdrawal', async () => {
  const command = {
    method: 'POST',
    path: '/api/action',
    body: { type: 'withdraw', id: 'note-1' },
  }
  for (const fault of [
    'forbidden',
    'missing link',
    'reversed',
    'wrong assignee',
    'moved',
    'changed',
  ]) {
    const { json } = await signCommand(
      command,
      context,
      JSON.stringify(config),
      secret,
      async (key, user) => {
        const item = await read(key, user)
        if (user && key === config.search) {
          if (fault === 'forbidden') throw Error('Denied')
          if (fault === 'missing link') item.fields.issuelinks = []
          if (fault === 'reversed')
            item.fields.issuelinks[0]!.type.outward = 'is blocked by'
          if (fault === 'wrong assignee')
            item.fields.assignee.accountId = 'other'
          if (fault === 'moved') item.key = 'OTHER-1'
          if (fault === 'changed') item.fields.status.name = 'Done'
        }
        return item
      },
    )
    assert.deepEqual(JSON.parse(json).issues, [], fault)
    assert.deepEqual(JSON.parse(json).body, command.body)
    assert.doesNotMatch(json, /Jamie|Alex/)
  }
})

test('reject unsupported calls before Jira contact', async () => {
  let reads = 0
  for (const [payload, ctx, cfg] of [
    [
      { method: 'POST', path: '/api/action', body: { type: 'switch' } },
      context,
      config,
    ],
    [{ method: 'GET', path: '/api/state?admin' }, context, config],
    [state, { ...context, actor: 'unknown' }, config],
    [state, { ...context, cloudId: 'other' }, config],
    [state, context, { ...config, search: 'X-4' }],
    [state, context, { ...config, sam: config.maya }],
    [state, context, { ...config, adapter: 'DEV-1' }],
  ] as const) {
    await assert.rejects(
      signCommand(payload, ctx, JSON.stringify(cfg), secret, async () => {
        reads++
      }),
    )
  }
  assert.equal(reads, 0)
})

test('personal memory removal uses the authenticated actor even after issue access is lost', async () => {
  const body = { type: 'forgetPersonal', id: 'record-1' }
  const { json, accessLost } = await signCommand(
    { method: 'POST', path: '/api/action', body, actor: 'forged' },
    context,
    JSON.stringify(config),
    secret,
    async () => undefined,
  )
  const command = JSON.parse(json)
  assert.equal(accessLost, true)
  assert.equal(command.actor, context.actor)
  assert.equal(command.role, 'sam')
  assert.deepEqual(command.issues, [])
  assert.deepEqual(command.body, body)
})

test('forward voice actions through the same signed channel as text commands', async () => {
  for (const body of [
    { type: 'call', sdp: 'session offer' },
    { type: 'end', id: 'call-123' },
  ]) {
    const { json } = await signCommand(
      { method: 'POST', path: '/api/action', body },
      context,
      JSON.stringify(config),
      secret,
      read,
    )
    assert.deepEqual(JSON.parse(json).body, body)
  }
})

test('forward a LIVE answer or a safe refusal without exposing transport diagnostics', async () => {
  const call = {
    state: { mode: 'LIVE' },
    call: { id: 'call-123', sdp: 'session answer', seconds: 30 },
  }
  assert.deepEqual(await readRemoteResponse(Response.json(call)), call)
  const message = 'This call exceeds the remaining allowance.'
  const refusal = Response.json(
    { statusCode: 422, message, internal: 'private' },
    { status: 422 },
  )
  assert.deepEqual(await readRemoteResponse(refusal), { message })
  const outage = await readRemoteResponse(
    new Response('provider diagnostics', { status: 503 }),
  )
  assert.ok('refresh' in outage && outage.refresh)
  assert.match(String(outage.message), /Workspace unavailable/)
  assert.doesNotMatch(JSON.stringify(outage), /diagnostics/)
  for (const response of [
    Response.json({ message: 'internal' }, { status: 403 }),
    Response.json({ message: 'internal' }, { status: 422 }),
    Response.json({ state: { mode: 'DEMO' } }),
    new Response('bad format', { status: 502 }),
  ])
    await assert.rejects(readRemoteResponse(response), /Unable to validate/)
})

test('call controls are role-bound and never read the Jira board', async () => {
  const body = { id: 'call', after: 0 }
  const { json } = await signCommand(
    { method: 'POST', path: '/api/call-controls', body },
    context,
    JSON.stringify(config),
    secret,
    async () => assert.fail('Unexpected Jira read'),
  )
  const request = JSON.parse(json)
  assert.equal(request.role, 'sam')
  assert.deepEqual(request.issues, [])
  assert.deepEqual(request.body, body)
  const controls = [{ seq: 1, action: 'quieter' }]
  assert.deepEqual(await readRemoteResponse(Response.json({ controls })), {
    controls,
  })
  await assert.rejects(
    readRemoteResponse(
      Response.json({ controls: [{ seq: 1, action: 'set', percent: 200 }] }),
    ),
  )
})

test('a team member sees the dependency only after every participant can still read it', async () => {
  const members = [
    { accountId: 'account3', name: 'Jo' },
    { accountId: 'account4', name: 'Ren' },
  ]
  const team = JSON.stringify({ ...config, members })
  const viewer = { ...context, actor: 'account3' }
  const reads: string[] = []
  const body = {
    type: 'colleague',
    request: { recipient: 'Ren', intent: 'ask', topic: 'blockers' },
  }
  const { json } = await signCommand(
    { method: 'POST', path: '/api/action', body },
    viewer,
    team,
    secret,
    async (key, user) => {
      reads.push([key, user].join('/'))
      return read(key, user)
    },
  )
  const command = JSON.parse(json)
  assert.deepEqual(reads.sort(), [
    'DEV-1/',
    'DEV-1/account1',
    'DEV-1/account2',
    'DEV-1/account4',
    'DEV-2/',
    'DEV-2/account1',
    'DEV-2/account2',
    'DEV-2/account4',
  ])
  assert.deepEqual(command.body, body)
  assert.deepEqual(command.names, {
    maya: 'Jamie',
    sam: 'Alex',
    'member-1': 'Jo',
    'member-2': 'Ren',
  })
  assert.equal(command.role, 'member-1')
  assert.equal(command.issues.length, 2)
  assert.doesNotMatch(json, /Other viewer text|account[124]|DEV-3|DEV-4/)
  for (const blocked of [viewer.actor, config.maya, config.sam, 'account4']) {
    const denied = await signCommand(
      state,
      viewer,
      team,
      secret,
      async (key, user) => {
        if ((user ?? viewer.actor) === blocked && key === config.adapter)
          throw Error('Denied')
        return read(key, user)
      },
    )
    const safe = JSON.parse(denied.json)
    assert.deepEqual(safe.issues, [])
    assert.deepEqual(safe.names, {
      maya: 'API owner',
      sam: 'Integrator',
      'member-1': 'Member 1',
      'member-2': 'Member 2',
    })
  }
})

test('a later batch with a changed dependency withholds the board for the whole team', async () => {
  const members = Array.from({ length: 7 }, (_, n) => ({
    accountId: 'extra' + n,
    name: 'Colleague ' + n,
  }))
  let reads = 0
  const result = await signCommand(
    state,
    context,
    JSON.stringify({ ...config, members }),
    secret,
    async (key, user) => {
      reads++
      const item = await read(key, user)
      if (user === 'extra6' && key === config.search)
        item.fields.status.name = 'Shipped'
      return item
    },
  )
  assert.equal(reads, 18)
  assert.deepEqual(JSON.parse(result.json).issues, [])
  assert.doesNotMatch(result.json, /Colleague|Shipped|DEV-3|DEV-4/)
})

test('voice links require current issue reads and a clean HTTPS fragment', async () => {
  const seen: string[] = []
  const signed = await signCommand(
    { method: 'POST', path: '/api/voice-link', body: { language: 'uk' } },
    context,
    JSON.stringify(config),
    secret,
    async (key, delegate) => {
      seen.push(delegate ?? context.actor)
      return read(key, delegate)
    },
  )
  assert.equal(JSON.parse(signed.json).issues.length, 4)
  assert.deepEqual(new Set(seen), new Set([config.maya, config.sam]))
  const token = randomBytes(32).toString('base64url')
  const voiceLink = 'https://mesiteia.example.org/voice/#' + token
  const response = (url: string) =>
    Response.json({ voiceLink: url, private: 'omitted' })
  assert.deepEqual(await readRemoteResponse(response(voiceLink)), { voiceLink })
  for (const bad of [
    voiceLink.replace('https:', 'http:'),
    voiceLink.replace('https://', 'https://user@'),
    voiceLink.replace('/voice/', '/voice/?extra=1'),
    voiceLink + 'x',
  ])
    await assert.rejects(readRemoteResponse(response(bad)))
})
