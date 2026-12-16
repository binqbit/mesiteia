import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { NeedsAuthenticationError } from '@forge/api'
import type { JiraPicker } from '../../../libs/common/jira-picker'
import { handler } from '../src/index'

const viewer = 'owner-of-adapter'
const peer = 'owner-of-api'
const fields = 'summary,status,assignee,issuelinks'
const action = {
  method: 'POST',
  path: '/api/action',
  body: { type: 'standup' },
}

function issue(api: boolean, delegated = false) {
  const ref = (api: boolean) =>
    api ? { id: '101', key: 'READ-1' } : { id: '102', key: 'READ-2' }
  return {
    ...ref(api),
    fields: {
      summary: delegated ? 'Peer view' : api ? 'Search API' : 'Adapter',
      status: { name: 'In Progress' },
      description: 'Private details',
      assignee: {
        accountId: api ? peer : viewer,
        displayName: api ? 'Alex' : 'Jo',
      },
      issuelinks: [
        {
          id: '501',
          type: { outward: 'blocks' },
          [api ? 'outwardIssue' : 'inwardIssue']: ref(!api),
        },
      ],
    },
  }
}

type Request = {
  target: {
    type: string
    remote: string
    provider?: string
    accountId?: string
  }
  path: string
  init: RequestInit
}

// Replace only the two platform hooks used by the installed Forge SDK. Exercise
// the registered resolver, route builder, asUser and invokeRemote unchanged.
function runtime(t: TestContext) {
  const key = randomBytes(32)
  const requests: Request[] = []
  const responses: Response[] = []
  const stub = (object: object, name: string, value: unknown) => {
    const previous = Object.getOwnPropertyDescriptor(object, name)
    Reflect.set(object, name, value)
    t.after(() => {
      if (previous) Object.defineProperty(object, name, previous)
      else Reflect.deleteProperty(object, name)
    })
  }
  stub(process.env, 'MESITEIA_JIRA_BINDING', 'discover')
  stub(process.env, 'FORGE_BRIDGE_SIGNING_KEY', key.toString('base64'))
  stub(globalThis, '__forge_runtime__', {
    appContext: { installationId: 'test-install' },
    lambdaContext: {},
  })
  stub(
    globalThis,
    '__forge_fetch__',
    async (target: Request['target'], path: string, init: RequestInit) => {
      requests.push({ target, path, init })
      return responses.shift() ?? new Response(null, { status: 500 })
    },
  )
  const invoke = (functionKey: string, payload?: unknown, accountId = viewer) =>
    handler(
      {
        call: { functionKey, payload },
        context: { cloudId: 'site', accountId: 'spoofed' },
      },
      { principal: { accountId } },
    )
  async function choose() {
    responses.push(
      Response.json({ issues: [issue(false)] }),
      Response.json({ issues: [issue(true)] }),
    )
    const result = (await invoke('jiraWork')) as JiraPicker
    assert.equal(result.mode, 'select')
    assert.equal(result.pairs.length, 1)
    assert.equal(result.pairs[0]!.role, 'sam')
    assert.doesNotMatch(JSON.stringify(result), /owner-of|Private details/)
    return { ticket: result.pairs[0]!.ticket }
  }
  return { requests, responses, invoke, choose, key }
}

test('the registered resolver discovers as the principal and signs only viewer fields after both Jira checks', async (t) => {
  const { requests, responses, choose, invoke, key } = runtime(t)
  const selection = await choose()
  responses.push(
    Response.json(issue(true)),
    Response.json(issue(false)),
    Response.json(issue(true, true)),
    Response.json(issue(false, true)),
    Response.json({ state: { mode: 'LIVE' } }),
  )
  const reply = await invoke('api', {
    ...action,
    selection,
    actor: 'spoofed',
    role: 'maya',
  })
  assert.deepEqual(reply, { state: { mode: 'LIVE' } })
  assert.equal(requests.length, 7)
  for (const [index, { target, init }] of requests.slice(0, 6).entries()) {
    assert.deepEqual(target, {
      type: 'fpp',
      remote: 'jira',
      provider: 'user',
      accountId: index < 4 ? undefined : peer,
    })
    assert.equal(init.method, 'GET')
    assert.ok(init.signal instanceof AbortSignal)
  }
  const queries = requests.slice(0, 2).map(({ path }) => {
    const url = new URL(path, 'https://jira.invalid')
    assert.equal(url.pathname, '/rest/api/3/search/jql')
    return Object.fromEntries(url.searchParams)
  })
  assert.deepEqual(queries, [
    {
      fields,
      maxResults: '20',
      jql: 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC',
    },
    { fields, maxResults: '1', jql: 'key in (READ-1)' },
  ])
  assert.deepEqual(
    requests.slice(2, 6).map((r) => r.path),
    [1, 2, 1, 2].map(
      (n) => '/rest/api/3/issue/READ-' + n + '?fields=' + fields,
    ),
  )

  const { target, path, init } = requests[6]!
  assert.deepEqual(target, { type: 'frc', remote: 'mesiteia-api' })
  assert.equal(path, '/forge/commands')
  assert.equal(init.method, 'POST')
  const headers = new Headers(init.headers)
  assert.equal(headers.get('content-type'), 'application/json')
  assert.ok(typeof init.body === 'string')
  assert.equal(
    headers.get('x-mesiteia-signature'),
    createHmac('sha256', key)
      .update('POST\n/forge/commands\n' + init.body)
      .digest('base64'),
  )
  assert.doesNotMatch(
    init.body,
    /Peer view|Private details|owner-of-api|spoofed|ticket/,
  )
  const cmd = JSON.parse(init.body)
  assert.equal(
    cmd.installationId,
    'ari:cloud:ecosystem::installation/test-install',
  )
  assert.equal(cmd.cloudId, 'site')
  assert.equal(cmd.actor, viewer)
  assert.equal(cmd.role, 'sam')
  assert.equal(cmd.path, action.path)
  assert.equal(cmd.method, action.method)
  assert.deepEqual(cmd.body, action.body)
  assert.deepEqual(
    cmd.issues.map((item: { summary: string }) => item.summary),
    ['Search API', 'Adapter'],
  )
})

test('a different principal cannot reuse a choice and a failed delegated read removes the shared board', async (t) => {
  const { requests, responses, choose, invoke } = runtime(t)
  const selection = await choose()
  const payload = { ...action, selection }
  await assert.rejects(invoke('api', payload, peer), /Check Mesiteia access/)
  assert.equal(requests.length, 2)
  const message = 'Check access to both Jira issues before continuing.'
  responses.push(
    Response.json(issue(true)),
    Response.json(issue(false)),
    Response.json(issue(true, true)),
    new Response(null, { status: 403 }),
    Response.json({ statusCode: 422, message }, { status: 422 }),
  )
  assert.deepEqual(await invoke('api', payload), { message, refresh: true })
  assert.equal(requests[5]!.target.accountId, peer)
  // The API still handles private withdrawals with an empty board.
  const body = String(requests[6]!.init.body)
  assert.deepEqual(JSON.parse(body).issues, [])
  assert.doesNotMatch(body, /Alex|Search API|Peer view|Private details/)
})

test('a lost viewer permission skips delegation and a Forge Remote error cannot leak to the browser', async (t) => {
  const { requests, responses, choose, invoke } = runtime(t)
  const selection = await choose()
  responses.push(
    new Response(null, { status: 404 }),
    Response.json(issue(false)),
    new Response('Private remote diagnostics', {
      status: 502,
      headers: { 'forge-proxy-error': 'INVALID_REMOTE' },
    }),
  )
  await assert.rejects(
    invoke('api', { method: 'GET', path: '/api/state', selection }),
    {
      message:
        'Unable to complete this request. Check Mesiteia access and reconnect.',
    },
  )
  assert.equal(requests.length, 5)
  assert.ok(requests.every(({ target }) => target.accountId === undefined))
  assert.equal(requests[4]!.target.remote, 'mesiteia-api')
  assert.deepEqual(JSON.parse(String(requests[4]!.init.body)).issues, [])
})

test('discovery preserves the SDK consent signal but hides Jira errors and rejects a missing principal', async (t) => {
  const { requests, responses, invoke } = runtime(t)
  const context = { accountId: viewer, cloudId: 'site' }
  assert.deepEqual(
    await handler({ call: { functionKey: 'jiraWork' }, context }),
    { mode: 'unavailable' },
  )
  assert.equal(requests.length, 0)
  responses.push(
    needsConsent(),
    new Response('Private upstream error', { status: 503 }),
  )
  await assert.rejects(invoke('jiraWork'), NeedsAuthenticationError)
  assert.deepEqual(await invoke('jiraWork'), { mode: 'unavailable' })
  assert.equal(requests.length, 2)
})

function needsConsent() {
  return new Response(null, {
    status: 401,
    headers: { 'forge-proxy-error': 'NEEDS_AUTHENTICATION_ERR' },
  })
}

test('a fresh consent challenge after discovery stops the command before invoking the remote', async (t) => {
  const { requests, responses, choose, invoke } = runtime(t)
  const selection = await choose()
  responses.push(Response.json(issue(true)), needsConsent())
  await assert.rejects(
    invoke('api', { ...action, selection }),
    NeedsAuthenticationError,
  )
  assert.equal(requests.length, 4)
  assert.ok(requests.every(({ target }) => target.type === 'fpp'))
})

test('fixed teams prompt the caller for Jira access on first open and after consent expires on a backup read', async (t) => {
  const { requests, responses, invoke } = runtime(t)
  process.env.MESITEIA_JIRA_BINDING = JSON.stringify({
    cloudId: 'site',
    maya: peer,
    sam: viewer,
    search: 'READ-1',
    adapter: 'READ-2',
    shortcut: 'READ-3',
  })
  const state = { method: 'GET', path: '/api/state' }
  assert.deepEqual(await invoke('jiraWork'), { mode: 'fixed' })
  responses.push(needsConsent(), needsConsent())
  await assert.rejects(invoke('api', state), NeedsAuthenticationError)
  responses.push(
    Response.json(issue(true)),
    Response.json(issue(false)),
    Response.json(issue(true, true)),
    Response.json(issue(false, true)),
    needsConsent(),
  )
  await assert.rejects(invoke('api', state), NeedsAuthenticationError)
  assert.equal(requests.length, 7)
  assert.ok(requests.every(({ target }) => target.type === 'fpp'))
})

test('a peer authorization failure withholds work without asking the caller to authorize the peer', async (t) => {
  const { requests, responses, choose, invoke } = runtime(t)
  const selection = await choose()
  responses.push(
    Response.json(issue(true)),
    Response.json(issue(false)),
    needsConsent(),
    needsConsent(),
    Response.json({ state: { mode: 'LIVE' } }),
  )
  assert.deepEqual(
    await invoke('api', { method: 'GET', path: '/api/state', selection }),
    { state: { mode: 'LIVE' } },
  )
  const command = JSON.parse(String(requests.at(-1)!.init.body))
  assert.deepEqual(command.issues, [])
  assert.deepEqual(command.names, { maya: 'API owner', sam: 'Integrator' })
})
