import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPair, SignJWT } from 'jose'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { authenticate } from './forge'
import { signCommand } from '../forge/src/bridge'
import { jiraBindingId } from '../../libs/common/jira'

test('Forge accepts a signed site-bound request once identity and context agree', async (t) => {
  const pair = await generateKeyPair('RS256')
  const key = randomBytes(32)
  const cloudId = 'site'
  const installationId = 'ari:cloud:ecosystem::installation/abc'
  const appUuid = randomUUID()
  const envUuid = randomUUID()
  const id = 'ari:cloud:ecosystem::app/' + appUuid
  const prefix = 'ari:cloud:ecosystem::environment/'
  const environment = { id: prefix + appUuid + '/' + envUuid }
  const binding = {
    cloudId,
    maya: 'one',
    sam: 'two',
    search: 'DEV-1',
    adapter: 'DEV-2',
  }
  const env = {
    MESITEIA_JIRA_BINDING: JSON.stringify(binding),
    FORGE_BRIDGE_SIGNING_KEY: key.toString('base64'),
    FORGE_APP_ID: id,
    FORGE_ENVIRONMENT_ID: environment.id,
  }
  const app = {
    id,
    environment,
    installationId,
    installation: { id: installationId, contexts: [{ name: 'jira', cloudId }] },
  }
  const token = async (overrides = {}, audience = id) =>
    'Bearer ' +
    (await new SignJWT({
      app,
      context: { cloudId },
      ...overrides,
    })
      .setProtectedHeader({ alg: 'RS256' })
      .setAudience(audience)
      .setIssuer('forge/invocation-token')
      .setIssuedAt()
      .setExpirationTime('1m')
      .sign(pair.privateKey))
  const header = await token()
  const signed = await signCommand(
    {
      method: 'POST',
      path: '/api/action',
      body: { type: 'withdraw', id: 'note-1', requestId: randomUUID() },
    },
    { actor: binding.sam, installationId, cloudId },
    env.MESITEIA_JIRA_BINDING,
    env.FORGE_BRIDGE_SIGNING_KEY,
    async () => undefined,
  )
  const received = await authenticate(
    Buffer.from(signed.json),
    header,
    signed.signature,
    env,
    async () => pair.publicKey,
  )
  assert.deepEqual(received, JSON.parse(signed.json))
  await assert.rejects(
    authenticate(
      Buffer.from(signed.json + ' '),
      header,
      signed.signature,
      env,
      async () => pair.publicKey,
    ),
    /Invalid Forge request/,
  )
  const bindingId = createHash('sha256')
    .update(
      JSON.stringify([cloudId, 'one', 'two', 'DEV-1', 'DEV-2', null, null]),
    )
    .digest('hex')
  const body = {
    installationId,
    cloudId,
    actor: 'one',
    role: 'maya',
    bindingId,
    names: { maya: 'A', sam: 'B' },
    issuedAt: Date.now(),
    nonce: randomUUID(),
    method: 'GET',
    path: '/api/state',
    issues: [
      { kind: 'search', key: 'DEV-1', summary: 'Server', status: 'Open' },
      { kind: 'adapter', key: 'DEV-2', summary: 'Client', status: 'Open' },
    ],
  }
  const verify = (
    edit = {},
    auth = header,
    badSignature = false,
    config = env,
  ) => {
    const raw = Buffer.from(JSON.stringify({ ...body, ...edit }))
    const signature = createHmac('sha256', key)
      .update('POST\n/forge/commands\n')
      .update(raw)
      .digest('base64')
    return authenticate(
      raw,
      auth,
      badSignature ? 'invalid' : signature,
      config,
      async () => pair.publicKey,
    )
  }
  assert.deepEqual(await verify(), body)
  const environmentToken = (value: string) =>
    token({ app: { ...app, environment: { id: value } } })
  assert.deepEqual(
    await verify({}, await environmentToken(prefix + envUuid)),
    body,
  )
  for (const bad of [
    envUuid,
    prefix + randomUUID(),
    prefix + randomUUID() + '/' + envUuid,
    environment.id + '/',
    prefix + appUuid,
  ]) {
    await assert.rejects(
      verify({}, await environmentToken(bad)),
      /Invalid Forge request/,
    )
  }
  await assert.rejects(
    verify(
      {},
      await token({
        app: {
          ...app,
          id: 'ari:cloud:ecosystem::app/' + randomUUID(),
          environment: { id: prefix + envUuid },
        },
      }),
    ),
    /Invalid Forge request/,
  )
  assert.deepEqual((await verify({ issues: [] })).issues, [])
  for (const mutation of [
    { cloudId: 'another' },
    { actor: 'two' },
    { role: 'sam' },
    { bindingId: 'x'.repeat(64) },
    { nonce: 'missing' },
    { issuedAt: Date.now() - 31000 },
    { method: 'POST' },
    { issues: body.issues.slice(1) },
    { issues: [body.issues[0], body.issues[0]] },
    { installationId: 'ari:cloud:ecosystem::installation/other' },
  ])
    await assert.rejects(verify(mutation), /Invalid Forge request/)
  for (const auth of [
    '',
    await token({}, 'wrong'),
    await token({ actorAccountId: 'admin' }),
    await token({ principal: 'other' }),
    await token({ icLabel: 'unsupported' }),
    await token({
      app: {
        ...app,
        installation: {
          id: installationId,
          contexts: [{ name: 'confluence', cloudId }],
        },
      },
    }),
    await token({ app: { ...app, environment: { id: 'other' } } }),
    await token({ context: { cloudId: 'another' } }),
  ]) {
    await assert.rejects(verify({}, auth), /Invalid Forge request/)
  }
  await assert.rejects(verify({}, header, true), /Invalid Forge request/)

  await t.test(
    'a private call requires a matching Forge identity and a dedicated empty workspace',
    async () => {
      const discover = { ...env, MESITEIA_JIRA_BINDING: 'discover' }
      const principal = await token({ principal: binding.maya })
      const privateCall = await signCommand(
        {
          method: 'POST',
          path: '/api/action',
          body: { type: 'call', requestId: randomUUID(), sdp: 'offer' },
          selection: { ticket: 'private' },
        },
        { installationId, cloudId, actor: binding.maya },
        discover.MESITEIA_JIRA_BINDING,
        discover.FORGE_BRIDGE_SIGNING_KEY,
        async () => assert.fail('A private call must not read Jira issues'),
      )
      assert.equal(privateCall.accessLost, false)
      const command = await authenticate(
        Buffer.from(privateCall.json),
        principal,
        privateCall.signature,
        discover,
        async () => pair.publicKey,
      )
      assert.equal(command.privateOnly, true)
      assert.equal(command.actor, binding.maya)
      assert.deepEqual(command.issues, [])
      assert.deepEqual(command.names, { maya: 'You' })
      const refused = /Invalid Forge request/
      await assert.rejects(verify(command, principal), refused)
      await assert.rejects(verify({ privateOnly: true }, principal), refused)
      await assert.rejects(verify(command, principal, true, discover), refused)
      await assert.rejects(
        verify(
          command,
          await token({ principal: binding.sam }),
          false,
          discover,
        ),
        refused,
      )
      // Re-sign each edit to exercise the private projection checks independently
      // of the raw-body MAC and the principal claim.
      for (const edit of [
        { privateOnly: false },
        { privateOnly: undefined },
        { bindingId },
        { actor: binding.sam },
        { role: 'sam' },
        { names: { maya: 'You', sam: 'Peer' } },
        { names: { maya: 'Other' } },
        { issues: body.issues },
        { cloudId: 'another' },
        { installationId: 'ari:cloud:ecosystem::installation/other' },
        {
          handoff: {
            search: binding.search,
            adapter: binding.adapter,
            searchId: '10',
            adapterId: '11',
            maya: bindingId,
            sam: bindingId,
          },
        },
        ...['share', 'standup', 'decision', 'schedule', 'colleague'].map(
          (type) => ({ body: { type } }),
        ),
      ])
        await assert.rejects(
          verify({ ...command, ...edit }, header, false, discover),
          refused,
        )
    },
  )

  const team = {
    ...binding,
    filters: 'DEV-3',
    members: [
      { accountId: 'three', name: 'Jo' },
      { accountId: 'four', name: 'Ren' },
    ],
  }
  const teamEnv = { ...env, MESITEIA_JIRA_BINDING: JSON.stringify(team) }
  const names = { ...body.names, 'member-1': 'Jo', 'member-2': 'Ren' }
  const participant = {
    actor: 'three',
    role: 'member-1',
    bindingId: jiraBindingId(team),
    names,
  }
  const memberToken = await token({ principal: 'three' })
  const verifyMember = (edit: object = {}, auth = memberToken) =>
    verify({ ...participant, ...edit }, auth, false, teamEnv)
  assert.deepEqual((await verifyMember()).names, names)
  const signedControls = await signCommand(
    {
      method: 'POST',
      path: '/api/call-controls',
      body: { id: 'call', after: 0 },
    },
    { installationId, cloudId, actor: participant.actor },
    teamEnv.MESITEIA_JIRA_BINDING,
    teamEnv.FORGE_BRIDGE_SIGNING_KEY,
    async () => assert.fail('Controls must not use Jira reads'),
  )
  const controls = await authenticate(
    Buffer.from(signedControls.json),
    memberToken,
    signedControls.signature,
    teamEnv,
    async () => pair.publicKey,
  )
  assert.equal(controls.role, 'member-1')
  assert.equal(controls.names['member-1'], 'Member 1')
  await assert.rejects(
    verifyMember({}, await token({ principal: 'one' })),
    /Invalid Forge request/,
  )
  for (const edit of [
    { actor: 'one' },
    { role: 'sam' },
    { role: 'member-2' },
    { role: 'member-01' },
    { role: 'member-3' },
    { bindingId },
    { names: body.names },
    { names: { ...names, 'member-3': 'Visitor' } },
    { names: { ...names, 'member-2': 'Jo' } },
    { names: { ...names, admin: 'Admin' } },
    { issues: [] },
    {
      issues: [
        ...body.issues,
        { kind: 'filters', key: 'DEV-3', summary: 'My task', status: 'Open' },
      ],
    },
  ])
    await assert.rejects(verifyMember(edit), /Invalid Forge request/)
})
