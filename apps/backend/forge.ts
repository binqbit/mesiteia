import { matchesEnvironment } from '../../libs/common/forge-environment.mjs'
import { timingSafeEqual } from 'node:crypto'
import type { JWTVerifyGetKey } from 'jose'
import { z } from 'zod'
import {
  handoffId,
  isPrivateAction,
  participantId,
  privateBindingId,
  sameProject,
} from '../../libs/common/jira-handoff'
import type { Role } from '../../libs/common/contract'
import {
  commandMac,
  isIssueKey,
  jiraBindingId,
  jiraRoster,
  readBridgeKey,
  readJiraBinding,
  type JiraBinding,
} from '../../libs/common/jira'

const id = z.string().trim().min(1).max(128)
const issue = z.strictObject({
  key: z.string().refine(isIssueKey),
  kind: z.enum(['search', 'adapter', 'filters', 'shortcut']),
  summary: z.string().min(1).max(512),
  status: z.string().min(1).max(128),
})
const role = z.custom<Role>(
  (v) => typeof v === 'string' && /^(?:maya|sam|member-[1-9]\d*)$/.test(v),
)
const displayName = z.string().min(1).max(256)
const command = z.strictObject({
  installationId: z
    .string()
    .regex(/^ari:cloud:ecosystem::installation\/[\w-]+$/),
  cloudId: id,
  actor: id,
  role,
  bindingId: z.hash('sha256'),
  privateOnly: z.literal(true).optional(),
  handoff: z
    .strictObject({
      search: z.string().refine(isIssueKey),
      adapter: z.string().refine(isIssueKey),
      searchId: id,
      adapterId: id,
      maya: z.hash('sha256'),
      sam: z.hash('sha256'),
    })
    .optional(),
  issuedAt: z.number().int(),
  nonce: z.uuid(),
  method: z.enum(['GET', 'POST']),
  path: z.enum([
    '/api/state',
    '/api/action',
    '/api/call-controls',
    '/api/voice-link',
  ]),
  body: z.unknown().optional(),
  issues: z.array(issue).max(4),
  names: z
    .object({ maya: displayName })
    .catchall(displayName)
    .refine((names) =>
      Object.keys(names).every((r) => role.safeParse(r).success),
    ),
})
const claims = z.object({
  context: z.object({ cloudId: id }),
  app: z.object({
    id: z.string(),
    environment: z.object({ id: z.string() }),
    installationId: z.string(),
    installation: z.object({
      id: z.string(),
      contexts: z.array(
        z.object({ name: z.string(), cloudId: z.string().optional() }),
      ),
    }),
  }),
})
export type ForgeRequest = z.infer<typeof command>
let jwks: JWTVerifyGetKey | undefined

// The Nest route must reserve the verified nonce atomically before dispatching an action.
export async function verifyForge(
  raw: Buffer,
  authorization: string,
  signature: string,
): Promise<ForgeRequest> {
  const { createRemoteJWKSet } = await import('jose')
  jwks ??= createRemoteJWKSet(
    new URL('https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json'),
  )
  return authenticate(raw, authorization, signature, process.env, jwks)
}

function checkSignature(raw: Buffer, signature: string, key: string) {
  if (!raw?.length || raw.length > 128 * 1024) throw new Error('Invalid length')
  const mac = commandMac(readBridgeKey(key), raw)
  const supplied = Buffer.from(signature, 'base64')
  if (supplied.length !== mac.length || !timingSafeEqual(mac, supplied))
    throw new Error('Invalid signature')
}

function checkPrivate(input: ForgeRequest) {
  if (
    input.handoff ||
    input.bindingId !== privateBindingId(input.actor) ||
    input.role !== 'maya' ||
    input.names.maya !== 'You' ||
    Object.keys(input.names).length !== 1 ||
    input.issues.length !== 0 ||
    (input.path === '/api/action' && !isPrivateAction(input.body))
  )
    throw Error('Invalid private command')
}

// The resolver signs only the chosen pair, using pseudonyms for the two
// participants. Require the actor in the authenticated role even when Jira
// withheld the whole board. That path still supports private withdrawals.
function checkHandoff(input: ForgeRequest) {
  const { handoff, issues, role, names } = input
  if (
    !handoff ||
    (role !== 'maya' && role !== 'sam') ||
    handoff[role] !== participantId(input.actor) ||
    input.bindingId !== handoffId(handoff) ||
    !sameProject(handoff.search, handoff.adapter) ||
    handoff.search === handoff.adapter ||
    handoff.searchId === handoff.adapterId ||
    !names.maya ||
    !names.sam ||
    Object.keys(names).length !== 2
  )
    throw Error('Unrecognized handoff')
  if (!issues.length) return
  const [api, adapter, alternative] = issues
  if (
    api.kind !== 'search' ||
    api.key !== handoff.search ||
    adapter?.kind !== 'adapter' ||
    adapter.key !== handoff.adapter ||
    issues.length > 3 ||
    (alternative &&
      (role !== 'sam' ||
        alternative.kind !== 'shortcut' ||
        !sameProject(api.key, alternative.key) ||
        alternative.key === api.key ||
        alternative.key === adapter.key))
  )
    throw Error('Invalid issue projection')
}

function checkBinding(input: ForgeRequest, config: JiraBinding) {
  if (input.handoff || input.privateOnly) throw Error('Unexpected selection')
  const roster = jiraRoster(config)
  if (
    config.cloudId !== input.cloudId ||
    roster.find((p) => p.role === input.role)?.accountId !== input.actor ||
    input.bindingId !== jiraBindingId(config) ||
    Object.keys(input.names).length !== roster.length ||
    roster.some(
      (p) =>
        !Object.hasOwn(input.names, p.role) ||
        (p.name &&
          input.names[p.role] !==
            (input.issues.length ? p.name : p.placeholder)),
    )
  )
    throw new Error('Unrecognized Jira binding')

  const kinds = new Set(input.issues.map((i) => i.kind))
  if (
    kinds.size !== input.issues.length ||
    (kinds.size > 0 && (!kinds.has('search') || !kinds.has('adapter'))) ||
    (input.role !== 'sam' && kinds.size > 2) ||
    input.issues.some((i) => config[i.kind] !== i.key)
  )
    throw new Error('Unrecognized issue set')
}

async function checkInvocation(
  input: ForgeRequest,
  token: string,
  appId: string,
  envId: string,
  keys: JWTVerifyGetKey,
) {
  const { jwtVerify } = await import('jose')
  const { payload } = await jwtVerify(token, keys, {
    issuer: 'forge/invocation-token',
    audience: appId,
    requiredClaims: ['exp', 'iat'],
  })
  const { app, context } = claims.parse(payload)
  if (
    payload.actorAccountId !== undefined ||
    payload.icLabel !== undefined ||
    (payload.principal !== undefined && payload.principal !== input.actor) ||
    app.id !== appId ||
    !matchesEnvironment(appId, envId, app.environment.id) ||
    context.cloudId !== input.cloudId ||
    app.installation.id !== input.installationId ||
    app.installationId !== input.installationId ||
    !app.installation.contexts.some(
      (c) => c.name === 'jira' && c.cloudId === input.cloudId,
    ) ||
    Math.abs(Date.now() - input.issuedAt) > 30_000
  )
    throw new Error('Unrecognized Forge invocation')
}

export async function authenticate(
  raw: Buffer,
  authorization: string,
  signature: string,
  env: NodeJS.ProcessEnv,
  keys: JWTVerifyGetKey,
): Promise<ForgeRequest> {
  try {
    const {
      FORGE_APP_ID: appId,
      FORGE_ENVIRONMENT_ID: envId,
      FORGE_BRIDGE_SIGNING_KEY: key,
    } = env
    const token = /^Bearer ([\w.-]+)$/i.exec(authorization)?.[1]
    if (!appId || !envId || !key || !token)
      throw new Error('Missing authorization')
    checkSignature(raw, signature, key)
    const input = command.parse(JSON.parse(raw.toString('utf8')))
    if (
      input.method === 'GET'
        ? input.path !== '/api/state' || input.body !== undefined
        : input.path === '/api/state' || !input.body
    )
      throw new Error('Invalid operation')
    if (env.MESITEIA_JIRA_BINDING === 'discover') {
      if (input.privateOnly) checkPrivate(input)
      else checkHandoff(input)
    } else checkBinding(input, readJiraBinding(env.MESITEIA_JIRA_BINDING ?? ''))
    await checkInvocation(input, token, appId, envId, keys)
    return input
  } catch {
    // No account, request, validation details, remote token or secret in client errors.
    throw new Error('Invalid Forge request')
  }
}
