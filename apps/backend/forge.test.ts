import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPair, SignJWT } from 'jose'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { authenticate } from './forge'
import { signCommand } from '../forge/src/bridge'

test('Forge accepts a signed site-bound request once identity and context agree', async () => {
  const pair = await generateKeyPair('RS256')
  const key = randomBytes(32)
  const cloudId = 'site'
  const installationId = 'ari:cloud:ecosystem::installation/abc'
  const id = 'ari:cloud:ecosystem::app/app'
  const environment = { id: 'ari:cloud:ecosystem::environment/app/prod' }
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
  const verify = (edit = {}, auth = header, badSignature = false) => {
    const raw = Buffer.from(JSON.stringify({ ...body, ...edit }))
    const signature = createHmac('sha256', key)
      .update('POST\n/forge/commands\n')
      .update(raw)
      .digest('base64')
    return authenticate(
      raw,
      auth,
      badSignature ? 'invalid' : signature,
      env,
      async () => pair.publicKey,
    )
  }
  assert.deepEqual(await verify(), body)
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
})
