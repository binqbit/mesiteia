import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { NeedsAuthenticationError } from '@forge/api'
import type { JiraPicker } from '../../../libs/common/jira-picker'
import { privateBindingId } from '../../../libs/common/jira-handoff'
import { handler } from '../src/index'
import { forgePlatform } from './platform'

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

function runtime(t: TestContext, currentIssue?: { id: string; key: string }) {
  const key = randomBytes(32)
  const { requests, responses, stub } = forgePlatform(
    t,
    currentIssue ? 'mesiteia-issue' : 'mesiteia',
  )
  stub(process.env, 'MESITEIA_JIRA_BINDING', 'discover')
  stub(process.env, 'FORGE_BRIDGE_SIGNING_KEY', key.toString('base64'))
  const invoke = (functionKey: string, payload?: unknown, accountId = viewer) =>
    handler(
      {
        call: { functionKey, payload },
        context: {
          cloudId: 'site',
          accountId: 'spoofed',
          extension: currentIssue
            ? { type: 'jira:issueAction', issue: currentIssue }
            : { type: 'jira:globalPage' },
        },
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

test('private chat and voice are scoped to the Jira principal even without assignments', async (t) => {
  const { requests, responses, invoke } = runtime(t)
  responses.push(Response.json({ issues: [] }))
  assert.deepEqual(await invoke('jiraWork'), {
    mode: 'select',
    issues: [],
    pairs: [],
    more: false,
    privateAvailable: true,
  })
  const state = { method: 'GET', path: '/api/state' }
  for (const command of [
    state,
    { ...action, body: { type: 'message', text: 'Hello' } },
    { ...action, body: { type: 'call', sdp: 'audio' } },
    { ...action, path: '/api/call-controls', body: { id: 'call', after: 0 } },
    { ...action, body: { type: 'end', id: 'call' } },
    { ...action, path: '/api/voice-link', body: {} },
  ]) {
    responses.push(Response.json({ state: { mode: 'LIVE' } }))
    await invoke('api', {
      ...command,
      selection: { ticket: 'private' },
      actor: peer,
      role: 'sam',
      cloudId: 'forged',
      issues: [issue(true)],
    })
    const request = requests.at(-1)!
    assert.equal(request.target.remote, 'mesiteia-api')
    const signed = JSON.parse(String(request.init.body))
    assert.equal(signed.privateOnly, true)
    assert.equal(signed.bindingId, privateBindingId(viewer))
    assert.equal(signed.actor, viewer)
    assert.equal(signed.cloudId, 'site')
    assert.equal(signed.role, 'maya')
    assert.deepEqual(signed.names, { maya: 'You' })
    assert.deepEqual(signed.issues, [])
    assert.equal(signed.handoff, undefined)
  }
  responses.push(Response.json({ state: { mode: 'LIVE' } }))
  await invoke('api', { ...state, selection: { ticket: 'private' } }, peer)
  const other = JSON.parse(String(requests.at(-1)!.init.body))
  assert.notEqual(other.bindingId, privateBindingId(viewer))
  assert.equal(other.bindingId, privateBindingId(peer))
  assert.equal(requests.filter((r) => r.target.remote === 'jira').length, 1)
})

test('a private ticket cannot select teammates, issue data or a fixed workspace', async (t) => {
  const { requests, invoke } = runtime(t)
  const selection = { ticket: 'private' }
  const state = { method: 'GET', path: '/api/state', selection }
  for (const extra of [
    { actor: peer },
    { shortcut: 'READ-1' },
    { role: 'maya' },
  ])
    await assert.rejects(
      invoke('api', { ...state, selection: { ...selection, ...extra } }),
      /Check Mesiteia access/,
    )
  for (const type of [
    'share',
    'withdraw',
    'standup',
    'decision',
    'schedule',
    'colleague',
  ])
    await assert.rejects(
      invoke('api', { ...action, selection, body: { type } }),
      /Check Mesiteia access/,
    )
  process.env.MESITEIA_JIRA_BINDING = JSON.stringify({
    cloudId: 'site',
    maya: peer,
    sam: viewer,
    search: 'READ-1',
    adapter: 'READ-2',
  })
  await assert.rejects(invoke('api', state), /Check Mesiteia access/)
  assert.equal(requests.length, 0)
})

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
  assert.deepEqual(await invoke('jiraWork'), {
    mode: 'unavailable',
    privateAvailable: true,
  })
  assert.equal(requests.length, 2)
  // Losing Jira search does not revoke the actor's private assistant. A
  // normal private refusal should leave the chat open without force-refresh.
  const message = 'The voice allowance is low.'
  responses.push(Response.json({ statusCode: 422, message }, { status: 422 }))
  assert.deepEqual(
    await invoke('api', {
      ...action,
      selection: { ticket: 'private' },
      body: { type: 'call', sdp: 'audio' },
    }),
    { message },
  )
  assert.equal(requests[2]!.target.remote, 'mesiteia-api')
  process.env.FORGE_BRIDGE_SIGNING_KEY = ''
  assert.deepEqual(await invoke('jiraWork'), { mode: 'unavailable' })
  assert.equal(requests.length, 3)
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

const adapter = { id: '102', key: 'READ-2' }
const apiTask = { id: '101', key: 'READ-1' }

test('an issue action opens one recent or older handoff using trusted extension context and fresh checks', async (t) => {
  const { requests, responses, invoke } = runtime(t, adapter)
  responses.push(
    Response.json(issue(false)),
    Response.json({ issues: [issue(true)] }),
    Response.json(issue(true, true)),
    Response.json(issue(false, true)),
  )
  const result = (await invoke('jiraWork', {
    issue: apiTask,
    extension: { type: 'jira:issueAction', issue: apiTask },
    actor: peer,
  })) as JiraPicker
  assert.equal(result.mode, 'direct')
  assert.deepEqual(Object.keys(result).sort(), ['mode', 'ticket'])
  assert.equal(requests[0]!.path, '/rest/api/3/issue/READ-2?fields=' + fields)
  const query = new URL(requests[1]!.path, 'https://jira.invalid')
  assert.equal(query.searchParams.get('jql'), 'key in (READ-1)')
  assert.deepEqual(
    requests.map((r) => r.target.accountId),
    [undefined, undefined, peer, peer],
  )
  const selection = { ticket: result.ticket }
  const cmd = { method: 'GET', path: '/api/state', selection }
  await assert.rejects(invoke('api', cmd, peer), /Check Mesiteia access/)
  // Losing access between the issue action and first workspace read must
  // withhold the board before the remote sees anything about the issues.
  responses.push(
    Response.json(issue(true)),
    new Response(null, { status: 403 }),
    Response.json({ state: { mode: 'LIVE' } }),
  )
  await invoke('api', cmd)
  assert.equal(requests.length, 7)
  const signed = JSON.parse(String(requests[6]!.init.body))
  assert.deepEqual(signed.issues, [])
  assert.equal(signed.actor, viewer)
  assert.equal(signed.role, 'sam')
})

test('the issue action excludes closed, reassigned, inaccessible or replaced issues without reading their links', async (t) => {
  const { requests, responses, invoke } = runtime(t, adapter)
  const current = issue(false)
  for (const response of [
    new Response(null, { status: 404 }),
    Response.json({ ...current, id: '103' }),
    Response.json({ ...current, key: 'READ-3' }),
    Response.json({
      ...current,
      fields: { ...current.fields, assignee: { accountId: peer } },
    }),
    Response.json({
      ...current,
      fields: {
        ...current.fields,
        status: { name: 'Closed', statusCategory: { key: 'done' } },
      },
    }),
  ]) {
    responses.push(response)
    assert.deepEqual(await invoke('jiraWork'), {
      mode: 'select',
      focused: true,
      privateAvailable: true,
      issues: [],
      pairs: [],
      more: false,
    })
  }
  assert.equal(requests.length, 5)
  responses.push(needsConsent(), new Response(null, { status: 429 }))
  await assert.rejects(invoke('jiraWork'), NeedsAuthenticationError)
  assert.deepEqual(await invoke('jiraWork'), {
    mode: 'unavailable',
    focused: true,
    privateAvailable: true,
  })
  assert.ok(requests.every((r) => r.path.includes('/issue/READ-2?')))
})

test('an issue shortcut with missing peer access hides the handoff and offers the normal picker', async (t) => {
  const { requests, responses, invoke } = runtime(t, apiTask)
  responses.push(
    Response.json(issue(true)),
    Response.json({ issues: [issue(false)] }),
    Response.json(issue(true, true)),
    needsConsent(),
  )
  const result = (await invoke('jiraWork', {}, peer)) as JiraPicker
  assert.equal(result.mode, 'select')
  assert.equal(result.focused, true)
  assert.deepEqual(result.pairs, [])
  assert.doesNotMatch(
    JSON.stringify(result),
    /READ-2|Adapter|owner-of|Private details/,
  )
  responses.push(Response.json({ issues: [] }))
  const fallback = (await invoke(
    'jiraWork',
    { scope: 'assigned' },
    peer,
  )) as JiraPicker
  assert.equal(fallback.mode, 'select')
  assert.equal(fallback.focused, undefined)
  const search = new URL(requests.at(-1)!.path, 'https://jira.invalid')
  assert.match(search.searchParams.get('jql')!, /^assignee = currentUser/)
})

test('solo and incomplete issue matches require a manual choice without a delegated read', async (t) => {
  const { requests, responses, invoke } = runtime(t, adapter)
  const ownApi = issue(true)
  ownApi.fields.assignee.accountId = viewer
  for (const [linked, truncated] of [
    [ownApi, false],
    [issue(true), true],
  ] as const) {
    responses.push(
      Response.json(issue(false)),
      Response.json({ issues: [linked], isLast: !truncated }),
    )
    const result = (await invoke('jiraWork')) as JiraPicker
    assert.equal(result.mode, 'select')
    assert.equal(result.focused, true)
    assert.equal(result.more, truncated)
    assert.equal(result.pairs.length, truncated ? 1 : 2)
    if (!truncated) assert.ok(result.pairs.every((pair) => pair.solo))
  }
  assert.equal(requests.length, 4)
  assert.ok(requests.every((r) => !r.target.accountId))
})

test('a malformed issue context cannot select a browser-supplied task or open a fixed handoff automatically', async (t) => {
  const { requests, invoke } = runtime(t, { id: 'not-an-id', key: 'READ-2' })
  assert.deepEqual(await invoke('jiraWork', { issue: adapter }), {
    mode: 'unavailable',
    focused: true,
    privateAvailable: true,
  })
  process.env.MESITEIA_JIRA_BINDING = JSON.stringify({
    cloudId: 'site',
    maya: peer,
    sam: viewer,
    search: 'READ-1',
    adapter: 'READ-2',
  })
  assert.deepEqual(await invoke('jiraWork'), { mode: 'configured' })
  assert.equal(requests.length, 0)
})

test('several blocking links require a choice and never probe unrelated tasks or peers', async (t) => {
  const { requests, responses, invoke } = runtime(t, adapter)
  const current = issue(false)
  const other = { ...issue(true), id: '103', key: 'READ-3' }
  other.fields.issuelinks[0]!.id = '502'
  current.fields.issuelinks.push({
    id: '502',
    type: { outward: 'blocks' },
    inwardIssue: { id: other.id, key: other.key },
  })
  responses.push(
    Response.json(current),
    Response.json({ issues: [issue(true), other] }),
  )
  const result = (await invoke('jiraWork')) as JiraPicker
  assert.equal(result.mode, 'select')
  assert.equal(result.focused, true)
  assert.deepEqual(
    result.pairs.map((p) => p.search.key),
    ['READ-1', 'READ-3'],
  )
  assert.equal(requests.length, 2)
  const search = new URL(requests[1]!.path, 'https://jira.invalid')
  assert.equal(search.searchParams.get('jql'), 'key in (READ-1,READ-3)')
})
