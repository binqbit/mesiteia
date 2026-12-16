import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { JWTVerifyGetKey } from 'jose'
import { z } from 'zod'
import type { Issue } from '../../libs/common/contract'

const id = z.string().trim().min(1).max(128)
const issueKey = z
  .string()
  .max(64)
  .regex(/^[A-Z][A-Z0-9_]*-[1-9]\d*$/)
const binding = z.strictObject({
  cloudId: id,
  maya: id,
  sam: id,
  search: issueKey,
  adapter: issueKey,
  filters: issueKey.optional(),
  shortcut: issueKey.optional(),
})
const issue = z.strictObject({
  key: issueKey,
  kind: z.enum(['search', 'adapter', 'filters', 'shortcut']),
  summary: z.string().min(1).max(512),
  status: z.string().min(1).max(128),
})
const command = z.strictObject({
  installationId: z.string().regex(/^ari:cloud:ecosystem::installation\/[\w-]+$/),
  cloudId: id,
  actor: id,
  role: z.enum(['maya', 'sam']),
  bindingId: z.string().length(64),
  issuedAt: z.number().int(),
  nonce: z.uuid(),
  method: z.enum(['GET', 'POST']),
  path: z.enum(['/api/state', '/api/action']),
  body: z.unknown().optional(),
  issues: z.array(issue).max(4),
  names: z.strictObject({ maya: z.string().min(1).max(256), sam: z.string().min(1).max(256) }),
})
const claims = z.object({
  context: z.object({ cloudId: id }),
  app: z.object({
    id: z.string(),
    environment: z.object({ id: z.string() }),
    installationId: z.string(),
    installation: z.object({
      id: z.string(),
      contexts: z.array(z.object({ name: z.string(), cloudId: z.string().optional() })),
    }),
  }),
})
export type ForgeRequest = z.infer<typeof command> & { issues: Issue[] }
let jwks: JWTVerifyGetKey | undefined

// The Nest route must reserve the verified nonce atomically before dispatching an action.
export async function verifyForge(
  raw: Buffer,
  authorization: string,
  signature: string,
): Promise<ForgeRequest> {
  const { createRemoteJWKSet } = await import('jose')
  jwks ??= createRemoteJWKSet(new URL('https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json'))
  return authenticate(raw, authorization, signature, process.env, jwks)
}

export async function authenticate(
  raw: Buffer,
  authorization: string,
  signature: string,
  env: NodeJS.ProcessEnv,
  keys: JWTVerifyGetKey,
): Promise<ForgeRequest> {
  const denied = new Error('Invalid Forge request')
  try {
    const { FORGE_APP_ID: appId, FORGE_ENVIRONMENT_ID: envId, FORGE_BRIDGE_SIGNING_KEY: key } = env
    const token = /^Bearer ([\w.-]+)$/i.exec(authorization)?.[1]
    if (!appId || !envId || !key || !token || !raw?.length || raw.length > 128 * 1024) throw denied
    const secret = Buffer.from(key, 'base64')
    const supplied = Buffer.from(signature, 'base64')
    const mac = createHmac('sha256', secret).update('POST\n/forge/commands\n').update(raw).digest()
    if (
      secret.length !== 32 ||
      secret.toString('base64') !== key ||
      supplied.length !== mac.length ||
      !timingSafeEqual(mac, supplied)
    )
      throw denied

    const { jwtVerify } = await import('jose')
    const { payload } = await jwtVerify(token, keys, {
      issuer: 'forge/invocation-token',
      audience: appId,
      requiredClaims: ['exp', 'iat'],
    })
    const { app, context } = claims.parse(payload)
    const input = command.parse(JSON.parse(raw.toString('utf8')))
    if (
      payload.actorAccountId !== undefined ||
      payload.icLabel !== undefined ||
      (payload.principal !== undefined && payload.principal !== input.actor) ||
      app.id !== appId ||
      app.environment.id !== envId ||
      context.cloudId !== input.cloudId ||
      app.installation.id !== input.installationId ||
      app.installationId !== input.installationId ||
      !app.installation.contexts.some((c) => c.name === 'jira' && c.cloudId === input.cloudId) ||
      Math.abs(Date.now() - input.issuedAt) > 30_000
    )
      throw denied

    const config = binding.parse(JSON.parse(env.MESITEIA_JIRA_BINDING ?? ''))
    const issueKeys = [config.search, config.adapter, config.filters, config.shortcut].filter(Boolean)
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          config.cloudId,
          config.maya,
          config.sam,
          config.search,
          config.adapter,
          config.filters,
          config.shortcut,
        ]),
      )
      .digest('hex')
    if (
      config.cloudId !== input.cloudId ||
      config.maya === config.sam ||
      config[input.role] !== input.actor ||
      input.bindingId !== fingerprint ||
      new Set(issueKeys).size !== issueKeys.length ||
      issueKeys.some((k) => k?.split('-')[0] !== config.search.split('-')[0])
    )
      throw denied
    if (
      input.method === 'GET'
        ? input.path !== '/api/state' || input.body !== undefined
        : input.path !== '/api/action' || !input.body
    )
      throw denied

    const kinds = new Set(input.issues.map((i) => i.kind))
    if (
      kinds.size !== input.issues.length ||
      (kinds.size > 0 && (!kinds.has('search') || !kinds.has('adapter'))) ||
      (input.role === 'maya' && kinds.size > 2) ||
      input.issues.some((i) => config[i.kind] !== i.key)
    )
      throw denied
    return input
  } catch {
    // No account, request, validation details, remote token or secret in client errors.
    throw denied
  }
}
