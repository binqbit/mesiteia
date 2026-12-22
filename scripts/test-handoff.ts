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
import {
  rehearseHandoff,
  type Account,
  type Scenario,
} from '../apps/web/scripts/handoff-browser.js'
import { forgePath } from '../libs/common/jira'
import { migrate, openDatabase } from '../libs/database/store'
import { Queue } from '../libs/jobs/queue'

const cloudId = 'fixture-site'
const assignedQuery = 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC'
const installationId = 'ari:cloud:ecosystem::installation/local'
function issue(accountId: Account, scenario: Scenario) {
  const first = accountId === 'alex'
  const migration = scenario === 'migration'
  const blocker = migration ? { key: 'REL-41', id: '41' } : { key: 'SW-1', id: '1' }
  const blocked = migration ? { key: 'REL-42', id: '42' } : { key: 'SW-2', id: '2' }
  return {
    ...(first ? blocker : blocked),
    fields: {
      summary: migration
        ? first
          ? 'Prepare migration'
          : 'Release dashboard'
        : first
          ? 'Search API'
          : 'Search adapter',
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      assignee: { accountId, displayName: first ? 'Alex' : 'Dana' },
      description: 'Unrequested Jira details',
      issuelinks: [
        {
          id: 'edge',
          type: { outward: 'blocks' },
          [first ? 'outwardIssue' : 'inwardIssue']: first ? blocked : blocker,
        },
      ],
    },
  }
}

function readJira(issues: ReturnType<typeof issue>[], actor: Account, path: string) {
  const { pathname, searchParams } = new URL(path, 'https://jira.invalid')
  assert.equal(searchParams.get('fields'), 'summary,status,assignee,issuelinks')
  if (pathname === '/rest/api/3/search/jql') {
    const jql = searchParams.get('jql')
    if (!issues.length) {
      assert.equal(jql, assignedQuery)
      return Response.json({ issues: [] })
    }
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

async function rehearse(scenario: Scenario) {
  const issues = [issue('alex', scenario), issue('dana', scenario)]
  let assigned = scenario === 'private' ? [] : issues
  const { key, id } = issues[1]!
  // An operator's development key must never turn a rehearsal into a paid call.
  delete process.env.OPENAI_API_KEY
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
          return readJira(assigned, principal, path)
        }
        assert.equal(target.remote, 'mesiteia-api')
        assert.equal(path, forgePath)
        assert.equal(init.method, 'POST')
        assert.ok(typeof init.body === 'string')
        assert.doesNotMatch(init.body, /Unrequested Jira details/)
        const command = JSON.parse(init.body)
        if (command.privateOnly) {
          assert.equal(scenario, 'private')
          assert.equal(command.actor, principal)
          assert.equal(command.handoff, undefined)
          assert.deepEqual(command.issues, [])
          assert.deepEqual(command.names, { maya: 'You' })
        }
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
        if (scenario === 'private') {
          const result = await response.clone().text()
          if (!command.privateOnly || principal !== 'alex')
            assert.doesNotMatch(result, /orchid notebook/)
          if (command.privateOnly) assert.doesNotMatch(result, /SW-1|SW-2|blue binder/)
        }
        if (command.body?.type === 'standup') {
          await queue.relay(async (id) => {
            assert.ok(await queue.consume(id, Date.now()))
            meetings++
          }, Date.now())
        }
        return response
      },
    })
    await rehearseHandoff(
      (accountId, call) =>
        identity.run(accountId, () => {
          const extension =
            accountId === 'alex' || scenario === 'private'
              ? { type: 'jira:globalPage' }
              : { type: 'jira:issueAction', issue: { key, id } }
          return handler({ call, context: { cloudId, extension } }, { principal: { accountId } })
        }),
      scenario,
      () => {
        assigned = issues
      },
    )
    if (scenario === 'private') {
      assert.deepEqual(delegated, new Set(['alex']))
      assert.equal(meetings, 0)
      return
    }
    assert.deepEqual(delegated, new Set(['alex', 'dana']))
    assert.equal(meetings, scenario === 'automatic' ? 3 : 2)
  } finally {
    await server.close()
    await commands.close()
    await db.close()
  }
}

test('two Jira users coordinate through Custom UI, Forge Remote and a local LIVE server', () =>
  rehearse('manual'))
test('automatic updates change the plan without a status change and can be withdrawn in chat', () =>
  rehearse('automatic'))
test('a migration handoff respects explicit privacy requests and never assumes an API', () =>
  rehearse('migration'))
test('private chat starts without tasks and preserves a separate notebook after Jira work appears', () =>
  rehearse('private'))
