import assert from 'node:assert/strict'
import test from 'node:test'
import { randomBytes, randomUUID } from 'node:crypto'
import { SignJWT, generateKeyPair } from 'jose'
import { openDatabase, migrate } from '../../libs/database/store'
import { Queue } from '../../libs/jobs/queue'
import { commandMac } from '../../libs/common/jira'
import type { Result } from '../../libs/common/contract'
import { signCommand } from '../forge/src/bridge'
import { discoverWork } from '../forge/src/picker'
import { Commands } from './commands'
import { http } from './http'
import { authenticate } from './forge'

const owner = 'api-user'
const client = 'adapter-user'
const install = 'ari:cloud:ecosystem::installation/'
const appId = 'ari:cloud:ecosystem::app/mesiteia'
const envId = 'ari:cloud:ecosystem::environment/mesiteia/test'
const key = randomBytes(32)
const secret = key.toString('base64')
const env = {
  FORGE_APP_ID: appId,
  FORGE_ENVIRONMENT_ID: envId,
  FORGE_BRIDGE_SIGNING_KEY: secret,
  MESITEIA_JIRA_BINDING: 'discover',
}
const context = { actor: owner, cloudId: 'site', installationId: install + 'a' }

function issue(n: number, assign = client) {
  const api = n === 1
  return {
    key: 'SW-' + n,
    id: String(n),
    fields: {
      summary: api
        ? 'Search API'
        : n === 2
          ? 'Search adapter'
          : 'Settings panel',
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      assignee: {
        accountId: api ? owner : assign,
        displayName: api ? 'Alex' : 'Dana',
      },
      description: 'extra Jira fields stay in Jira',
      issuelinks:
        n === 3
          ? []
          : [
              {
                id: 'edge',
                type: { outward: 'blocks' },
                [api ? 'outwardIssue' : 'inwardIssue']: {
                  id: api ? '2' : '1',
                  key: api ? 'SW-2' : 'SW-1',
                },
              },
            ],
    },
  }
}

test('real resolver signing and Nest LIVE route enforce access and replay controls on simulated Jira issues and FITs', async (t) => {
  const db = await openDatabase('memory://')
  await migrate(db, 'LIVE')
  const commands = new Commands(db)
  const queue = new Queue(db, 'LIVE')
  const keys = await generateKeyPair('RS256')
  const verify = (raw: Buffer, bearer: string, mac: string) =>
    authenticate(raw, bearer, mac, env, async () => keys.publicKey)
  const api = await http(commands, 'LIVE', verify)
  await api.listen(0, '127.0.0.1')
  t.after(async () => {
    await api.close()
    await commands.close()
    await db.close()
  })
  const origin = await api.getUrl()
  assert.equal((await fetch(origin + '/api/state')).status, 403)
  const post = (json: string, signature: string, authorization: string) =>
    fetch(origin + '/forge/commands', {
      method: 'POST',
      body: json,
      headers: {
        'content-type': 'application/json',
        authorization,
        'x-mesiteia-signature': signature,
      },
    })
  async function token(
    { installationId, cloudId }: typeof context,
    principal?: string,
  ) {
    return (
      'Bearer ' +
      (await new SignJWT({
        context: { cloudId },
        principal,
        app: {
          id: appId,
          environment: { id: envId },
          installationId,
          installation: {
            id: installationId,
            contexts: [{ name: 'jira', cloudId }],
          },
        },
      })
        .setIssuer('forge/invocation-token')
        .setAudience(appId)
        .setIssuedAt()
        .setExpirationTime('2m')
        .setProtectedHeader({ alg: 'RS256' })
        .sign(keys.privateKey))
    )
  }
  let denied = ''
  async function session(
    viewer: typeof context,
    backup = false,
    assignee = client,
    slot?: 'sam' | 'maya',
  ) {
    const issues = [issue(1, assignee), issue(2, assignee), issue(3, assignee)]
    const choice = await discoverWork(viewer, secret, async (query) => ({
      issues: issues.filter((i) =>
        query.startsWith('key in')
          ? query.includes(i.key)
          : i.fields.assignee.accountId === viewer.actor,
      ),
    }))
    assert.equal(choice.mode, 'select')
    const ticket = choice.pairs.find((p) => !slot || p.role === slot)!.ticket
    const auth = await token(viewer)
    const sign = (action?: object) =>
      signCommand(
        {
          selection: { ticket, ...(backup && { shortcut: 'SW-3' }) },
          ...(action
            ? {
                method: 'POST',
                path: '/api/action',
                body: { requestId: randomUUID(), ...action },
              }
            : { method: 'GET', path: '/api/state' }),
          actor: 'not-trusted',
          cloudId: 'untrusted',
          role: 'sam',
        },
        viewer,
        'discover',
        secret,
        async (key, delegate) =>
          key === 'SW-2' && (delegate ?? viewer.actor) === denied
            ? undefined
            : issues.find((i) => i.key === key),
      )
    async function run(action?: object) {
      const { json, signature } = await sign(action)
      const r = await post(json, signature, auth)
      assert.equal(r.status, 200)
      const result = (await r.json()) as Result
      assert.doesNotMatch(
        JSON.stringify(result),
        /extra Jira fields|not-trusted|untrusted|api-user|adapter-user/,
      )
      assert.equal(result.state.mode, 'LIVE')
      return result
    }
    return { sign, run, auth }
  }
  const alex = await session(context)
  const dana = await session({ ...context, actor: client })
  // The private entry must work without an assignment or even a Jira read.
  async function personal(viewer: typeof context, action?: object) {
    const op = action
      ? {
          method: 'POST',
          path: '/api/action',
          body: { ...action, requestId: randomUUID() },
        }
      : { method: 'GET', path: '/api/state' }
    const { json, signature, accessLost } = await signCommand(
      { ...op, selection: { ticket: 'private' } },
      viewer,
      'discover',
      secret,
      async () => assert.fail('No Jira issues in private conversations'),
    )
    assert.equal(accessLost, false)
    const r = await post(json, signature, await token(viewer, viewer.actor))
    assert.equal(r.status, 200)
    return (await r.json()) as Result
  }
  const privateChat = await personal(context, {
    type: 'message',
    text: 'Remember the response format is stable.',
    source: 'chat',
  })
  const { state } = privateChat
  assert.equal(state.privateOnly, true)
  assert.equal(state.project, 'Private')
  assert.deepEqual(state.names, { maya: 'You' })
  assert.equal(state.notice, undefined)
  assert.deepEqual(state.issues, [])
  assert.equal(state.scheduled, false)
  assert.equal(state.nextRun, undefined)
  assert.deepEqual(state.notes[0].preview, [])
  assert.ok(!state.notes[0].sharedUntil)
  assert.deepEqual((await personal(context)).state.notes, state.notes)
  const sharing = await personal(context, {
    type: 'message',
    text: 'Share this update',
  })
  assert.match(sharing.reply!, /private/)
  for (const alt of [
    { actor: client },
    { cloudId: 'other' },
    { installationId: install + 'b' },
  ]) {
    assert.deepEqual((await personal({ ...context, ...alt })).state.notes, [])
  }
  assert.deepEqual((await alex.run()).state.notes, [])
  const first = await alex.sign()
  assert.equal((await post(first.json, first.signature, alex.auth)).status, 200)
  assert.equal((await post(first.json, first.signature, alex.auth)).status, 403)
  for (const mismatch of [
    { cloudId: 'bad' },
    { installationId: install + 'b' },
  ])
    assert.equal(
      (
        await post(
          first.json,
          first.signature,
          await token({ ...context, ...mismatch }),
        )
      ).status,
      403,
    )
  await assert.rejects(
    verify(
      Buffer.from(first.json),
      await token(context, client),
      first.signature,
    ),
  )
  const original = JSON.parse(first.json)
  for (const change of [
    { role: 'sam' },
    { actor: client },
    { handoff: undefined },
    { issues: [original.issues[1]] },
    {
      issues: [
        ...original.issues,
        { ...original.issues[1], kind: 'shortcut', key: 'BAD-3' },
      ],
    },
  ]) {
    const raw = Buffer.from(
      JSON.stringify({ ...original, ...change, nonce: randomUUID() }),
    )
    await assert.rejects(
      verify(raw, alex.auth, commandMac(key, raw).toString('base64')),
    )
  }
  const message = {
    type: 'message',
    text: 'Remember the cursor needs a second look.',
    requestId: randomUUID(),
  }
  const note = await alex.run(message)
  assert.equal((await alex.run(message)).state.notes.length, 1)
  assert.ok(note.noteId)
  const edit = await alex.run({
    type: 'save',
    id: note.noteId,
    text: 'The response format is stable. The cursor is fixed. Draft seven was a mess.',
  })
  const id = edit.state.notes[0].id
  assert.equal(edit.state.notes[0].sharedUntil, undefined)
  await alex.run({ type: 'share', id, hours: 1 })
  for (const other of [
    dana,
    await session({ ...context, cloudId: 'other' }),
    await session({ ...context, installationId: install + 'b' }),
    await session(context, false, 'different-owner'),
  ]) {
    const result = await other.run()
    assert.equal(result.state.notes.length, 0)
    assert.doesNotMatch(JSON.stringify(result), /Draft seven/)
  }
  const ready = await dana.run({
    type: 'save',
    text: 'I can use sample responses for the adapter.',
  })
  await dana.run({ type: 'share', id: ready.state.notes[0].id, hours: 1 })
  const meeting = async () => {
    const job = (await dana.run({ type: 'standup' })).state.standups[0].id
    await queue.consume(job, Date.now())
    const state = (await dana.run()).state
    assert.deepEqual(
      state.issues.map((i) => i.status),
      ['In Progress', 'In Progress'],
    )
    assert.doesNotMatch(JSON.stringify(state), /Draft seven/)
    return state.standups[0].plan!.title
  }
  assert.equal(await meeting(), 'Build the adapter with sample data')
  for (denied of [owner, client]) {
    for (const person of [alex, dana]) {
      const view = (await person.run()).state
      assert.equal(view.issues.length, 0)
      assert.ok(!view.standups.some((m) => m.plan))
      assert.deepEqual(view.exchanges, [])
    }
  }
  denied = ''
  const revised = await alex.run({
    type: 'save',
    id,
    text: 'The response format is stable. The cursor will change. Draft seven was a mess.',
  })
  await alex.run({ type: 'share', id: revised.state.notes[0].id, hours: 1 })
  assert.equal(await meeting(), 'Prepare adapter error tests')
  const withBackup = await session({ ...context, actor: client }, true)
  const plan = (await withBackup.run()).state.standups[0].plan!
  assert.match(JSON.stringify(plan.steps), /SW-3/)
  assert.doesNotMatch(JSON.stringify((await alex.run()).state), /SW-3/)
  denied = client
  await alex.run({ type: 'withdraw', id: revised.state.notes[0].id })
  denied = ''
  assert.equal((await dana.run()).state.standups[0].status, 'outdated')
  const solo = await session(context, false, owner, 'maya')
  const integrator = await session(context, false, owner, 'sam')
  assert.equal((await solo.run()).state.notes.length, 0)
  assert.equal((await integrator.run()).state.role, 'sam')

  // The same verified account can use a preference on a different pair,
  // without carrying grants, the source note or an installation identifier.
  const remember = await alex.run({
    type: 'message',
    text: 'Remember I prefer short morning calls. Keep the kickoff diagram here.',
  })
  const entry = remember.state.context!.personal![0]
  assert.equal(entry.detail, 'I prefer short morning calls')
  const elsewhere = await session(context, false, 'new-integrator')
  const next = await elsewhere.run()
  assert.deepEqual(next.state.context?.personal, [entry])
  assert.equal(next.state.notes.length, 0)
  assert.deepEqual(next.state.preparation?.facts, [])
  assert.doesNotMatch(
    JSON.stringify(next),
    /kickoff|diagram|siteOwners|Draft seven/,
  )
  const reply = await elsewhere.run({
    type: 'message',
    text: 'What do you remember about me?',
  })
  assert.match(reply.reply!, /short morning calls/)
  for (const other of [
    dana,
    solo,
    integrator,
    await session({ ...context, cloudId: 'second' }),
    await session({ ...context, installationId: install + 'c' }),
  ]) {
    const data = await other.run()
    assert.doesNotMatch(JSON.stringify(data), /short morning calls/)
  }
  const foreign = await dana.sign({ type: 'forgetPersonal', id: entry.id })
  assert.notEqual(
    (await post(foreign.json, foreign.signature, dana.auth)).status,
    200,
  )
  denied = client
  assert.equal((await alex.run()).state.context?.personal, undefined)
  denied = ''
  assert.deepEqual((await alex.run()).state.context?.personal, [entry])
  await elsewhere.run({ type: 'forgetPersonal', id: entry.id })
  const after = await alex.run({ type: 'save', text: 'Another local detail.' })
  assert.ok(after.state.notes.some((n) => n.id === remember.noteId))
  assert.deepEqual(after.state.context?.personal, [])
})
