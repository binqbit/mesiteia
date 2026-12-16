// Local Codegeist rehearsal. Only the Jira host and invocation issuer are fixtures.
// The compiled Custom UI, Forge resolver, signed Remote command and LIVE API run unchanged.
import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { generateKeyPair, SignJWT } from 'jose'
import { Commands } from '../apps/backend/commands'
import { authenticate } from '../apps/backend/forge'
import { http } from '../apps/backend/http'
import { handler } from '../apps/forge/src/index'
import { rehearseHandoff, type Account } from '../apps/web/scripts/handoff-browser.js'
import { forgePath } from '../libs/common/jira'
import { migrate, openDatabase } from '../libs/database/store'
import { Queue } from '../libs/jobs/queue'

const cloudId = 'fixture-site'
const assignedQuery = 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC'
const installationId = 'ari:cloud:ecosystem::installation/local'
const api = { key: 'SW-1', id: '1' }
const adapter = { key: 'SW-2', id: '2' }

function issue(accountId: Account) {
  const ownsApi = accountId === 'alex'
  return {
    ...(ownsApi ? api : adapter),
    fields: {
      summary: ownsApi ? 'Search API' : 'Search adapter',
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      assignee: { accountId, displayName: ownsApi ? 'Alex' : 'Dana' },
      description: 'Unrequested Jira details',
      issuelinks: [
        {
          id: 'edge',
          type: { outward: 'blocks' },
          [ownsApi ? 'outwardIssue' : 'inwardIssue']: ownsApi ? adapter : api,
        },
      ],
    },
  }
}

const issues = [issue('alex'), issue('dana')]
function readJira(actor: Account, path: string) {
  const { pathname, searchParams } = new URL(path, 'https://jira.invalid')
  assert.equal(searchParams.get('fields'), 'summary,status,assignee,issuelinks')
  if (pathname === '/rest/api/3/search/jql') {
    const jql = searchParams.get('jql')
    const found = issues.filter((i) =>
      jql === assignedQuery
        ? i.fields.assignee.accountId === actor
        : jql === 'key in (' + i.key + ')',
    )
    assert.equal(found.length, 1)
    return Response.json({ issues: found })
  }
  const found = issues.find((i) => pathname === '/rest/api/3/issue/' + i.key)
  assert.ok(found)
  return Response.json(found)
}

type Target = { remote: string; provider?: string; accountId?: string }

test('two Jira users coordinate through Custom UI, Forge Remote and a local LIVE server', async () => {
  const env = {
    FORGE_APP_ID: 'ari:cloud:ecosystem::app/mesiteia',
    FORGE_ENVIRONMENT_ID: 'ari:cloud:ecosystem::environment/mesiteia/test',
    FORGE_BRIDGE_SIGNING_KEY: randomBytes(32).toString('base64'),
    MESITEIA_JIRA_BINDING: 'discover',
  }
  Object.assign(process.env, env)
  const keys = await generateKeyPair('RS256')
  const db = await openDatabase('memory://')
  const commands = new Commands(db)
  const queue = new Queue(db, 'LIVE')
  const server = await http(commands, 'LIVE', (raw, bearer, mac) =>
    authenticate(raw, bearer, mac, env, async () => keys.publicKey),
  )
  try {
    await migrate(db, 'LIVE')
    await server.listen(0, '127.0.0.1')
    const origin = await server.getUrl()
    const identity = new AsyncLocalStorage<Account>()
    const delegated = new Set<Account>()
    let meetings = 0
    // Only stub the platform hooks below the Forge SDK. Preserve each tab's
    // authenticated principal across interleaved refreshes and async requests.
    Object.assign(globalThis, {
      __forge_runtime__: { appContext: { installationId: 'local' }, lambdaContext: {} },
      async __forge_fetch__(target: Target, path: string, init: RequestInit) {
        const principal = identity.getStore()
        assert.ok(principal)
        if (target.remote === 'jira') {
          assert.equal(init.method, 'GET')
          assert.equal(target.provider, 'user')
          if (target.accountId) {
            assert.equal(target.accountId, principal === 'alex' ? 'dana' : 'alex')
            delegated.add(principal)
          }
          return readJira(principal, path)
        }
        assert.equal(target.remote, 'mesiteia-api')
        assert.equal(path, forgePath)
        assert.equal(init.method, 'POST')
        assert.ok(typeof init.body === 'string')
        assert.doesNotMatch(init.body, /Unrequested Jira details/)
        const token = await new SignJWT({
          principal,
          context: { cloudId },
          app: {
            id: env.FORGE_APP_ID,
            environment: { id: env.FORGE_ENVIRONMENT_ID },
            installationId,
            installation: { id: installationId, contexts: [{ name: 'jira', cloudId }] },
          },
        })
          .setIssuer('forge/invocation-token')
          .setAudience(env.FORGE_APP_ID)
          .setIssuedAt()
          .setExpirationTime('1m')
          .setProtectedHeader({ alg: 'RS256' })
          .sign(keys.privateKey)
        const headers = new Headers(init.headers)
        headers.set('authorization', 'Bearer ' + token)
        const response = await fetch(origin + path, { ...init, headers, redirect: 'error' })
        assert.ok(response.ok, 'Local Remote returned ' + response.status)
        if (JSON.parse(init.body).body?.type === 'standup') {
          await queue.relay(async (id) => {
            assert.ok(await queue.consume(id, Date.now()))
            meetings++
          }, Date.now())
        }
        return response
      },
    })
    await rehearseHandoff((accountId, call) =>
      identity.run(accountId, () => {
        const extension =
          accountId === 'alex'
            ? { type: 'jira:globalPage' }
            : { type: 'jira:issueAction', issue: adapter }
        return handler({ call, context: { cloudId, extension } }, { principal: { accountId } })
      }),
    )
    assert.deepEqual(delegated, new Set(['alex', 'dana']))
    assert.equal(meetings, 2)
  } finally {
    await server.close()
    await commands.close()
    await db.close()
  }
})
