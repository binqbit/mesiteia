import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { discoverWork } from '../src/picker'
import { signCommand } from '../src/bridge'

const secret = randomBytes(32).toString('base64')
const context = {
  actor: 'adapter-account',
  cloudId: 'site',
  installationId: 'installed',
}
const request = { method: 'GET', path: '/api/state' }
function issue(n: number, owner = n === 1 ? 'api-account' : context.actor) {
  const other = n === 1 ? 2 : 1
  return {
    key: 'DEV-' + n,
    id: String(n),
    fields: {
      assignee: { accountId: owner, displayName: 'Owner ' + n },
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      summary: 'Task ' + n,
      description: 'unrelated',
      issuelinks:
        n > 2
          ? []
          : [
              {
                id: 'link',
                type: { outward: 'blocks' },
                [n === 1 ? 'outwardIssue' : 'inwardIssue']: {
                  id: String(other),
                  key: 'DEV-' + other,
                },
              },
            ],
    },
  }
}
const read = async (key: string) => issue(Number(key.split('-')[1]))
async function choose() {
  const calls: string[] = []
  const choice = await discoverWork(context, secret, async (jql, n) => {
    calls.push(jql)
    if (calls.length === 1) {
      assert.equal(n, 20)
      return { issues: [issue(2), issue(3)], nextPageToken: 'private-page' }
    }
    assert.equal(n, 1)
    return { issues: [issue(1)] }
  })
  assert.equal(choice.mode, 'select')
  assert.deepEqual(calls, [
    'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC',
    'key in (DEV-1)',
  ])
  assert.equal(choice.more, true)
  assert.deepEqual(
    choice.issues.map((i) => i.key),
    ['DEV-2', 'DEV-3'],
  )
  assert.doesNotMatch(
    JSON.stringify(choice),
    /-account|unrelated|private-page|displayName|issuelinks/,
  )
  assert.equal(choice.pairs.length, 1)
  assert.equal(choice.pairs[0]!.role, 'sam')
  return choice.pairs[0]!.ticket
}
test('discovery is read bounded and both issue views are checked again before a signed request', async () => {
  const ticket = await choose()
  const reads: string[] = []
  const { json } = await signCommand(
    { ...request, actor: 'forged', selection: { ticket, shortcut: 'DEV-3' } },
    context,
    'discover',
    secret,
    async (key, user) => {
      reads.push(key + '/' + (user ?? ''))
      return read(key)
    },
  )
  assert.deepEqual(reads.sort(), [
    'DEV-1/',
    'DEV-1/api-account',
    'DEV-2/',
    'DEV-2/api-account',
    'DEV-3/',
  ])
  assert.doesNotMatch(json, /api-account|unrelated|forged|ticket/)
  const body = JSON.parse(json)
  assert.equal(body.actor, context.actor)
  assert.equal(body.role, 'sam')
  assert.equal(body.issues.length, 3)
  const plain = await signCommand(
    { ...request, selection: { ticket } },
    context,
    'discover',
    secret,
    read,
  )
  assert.equal(JSON.parse(plain.json).bindingId, body.bindingId)
})
test('tickets cannot cross users, sites or installations, change roles or select arbitrary work', async () => {
  const ticket = await choose()
  for (const patch of [
    { actor: 'api-account' },
    { cloudId: 'other' },
    { installationId: 'other' },
  ])
    await assert.rejects(
      signCommand(
        { ...request, selection: { ticket } },
        { ...context, ...patch },
        'discover',
        secret,
        async () => assert.fail(),
      ),
    )
  for (const selection of [
    undefined,
    { ticket: ticket.slice(1) },
    { ticket, role: 'maya' },
    { ticket, shortcut: 'DEV-99' },
    { ticket, shortcut: 'X-3' },
  ])
    await assert.rejects(
      signCommand(
        { ...request, selection },
        context,
        'discover',
        secret,
        async () => assert.fail(),
      ),
    )
})
test('a missing linked issue does not leak through an embedded link or an unrestricted site query', async () => {
  const entry = await discoverWork(context, secret, async (jql) => ({
    issues: jql.startsWith('key in') ? [] : [issue(2)],
  }))
  assert.equal(entry.mode, 'select')
  assert.deepEqual(entry.pairs, [])
  assert.doesNotMatch(JSON.stringify(entry), /DEV-1/)
  const empty = await discoverWork(context, secret, async () => ({
    issues: [],
  }))
  assert.deepEqual(empty, {
    mode: 'select',
    issues: [],
    pairs: [],
    more: false,
  })
})

test('only a visible independent task can be selected as backup or survive a later recheck', async () => {
  const original = await choose()
  const independent = issue(4)
  independent.fields.issuelinks = issue(2).fields.issuelinks
  independent.fields.issuelinks[0]!.type.outward = 'relates to'
  for (const links of [
    issue(2).fields.issuelinks,
    undefined,
    null,
    [{ type: { outward: 'blocks' } }],
    [{ inwardIssue: { id: '3' } }],
    [{ id: 'link', type: { outward: 'blocks' }, outwardIssue: {} }],
  ]) {
    const backup = issue(3)
    const unknown = {
      ...backup,
      fields: { ...backup.fields, issuelinks: links },
    }
    const work = await discoverWork(context, secret, async (query) => ({
      issues: query.startsWith('key in')
        ? [issue(1)]
        : [issue(2), unknown, independent],
    }))
    assert.equal(work.mode, 'select')
    assert.deepEqual(
      work.issues.map((item) => [item.key, item.backupEligible]),
      [
        ['DEV-2', undefined],
        ['DEV-3', undefined],
        ['DEV-4', true],
      ],
    )
    const ticket = work.pairs[0]!.ticket
    await assert.rejects(
      signCommand(
        { ...request, selection: { ticket, shortcut: 'DEV-3' } },
        context,
        'discover',
        secret,
        async () => assert.fail('A rejected selection must not read Jira'),
      ),
      /Invalid selection/,
    )
    const { json } = await signCommand(
      { ...request, selection: { ticket: original, shortcut: 'DEV-3' } },
      context,
      'discover',
      secret,
      async (key) => (key === 'DEV-3' ? unknown : read(key)),
    )
    assert.deepEqual(
      JSON.parse(json).issues.map((i: { key: string }) => i.key),
      ['DEV-1', 'DEV-2'],
    )
  }
})

test('a completed issue in either Jira view closes the discovered handoff but preserves private controls', async () => {
  const ticket = await choose()
  for (const doneKey of ['DEV-1', 'DEV-2']) {
    for (const peer of [true, false]) {
      const { json } = await signCommand(
        {
          method: 'POST',
          path: '/api/action',
          body: { type: 'forget', id: 'n' },
          selection: { ticket },
        },
        context,
        'discover',
        secret,
        async (key, delegate) => {
          const task = await read(key)
          if (key === doneKey && !!delegate === peer)
            task.fields.status.statusCategory.key = 'done'
          return task
        },
      )
      const cmd = JSON.parse(json)
      assert.deepEqual(cmd.issues, [])
      assert.deepEqual(cmd.names, { maya: 'API owner', sam: 'Integrator' })
      assert.equal(cmd.body.type, 'forget')
    }
  }
})

test('revocation, reassignment and a reused issue key remove shared context while leaving private withdrawal possible', async () => {
  const ticket = await choose()
  for (const problem of [
    'denied',
    'changed',
    'reused',
    'blocked alternative',
  ]) {
    const { json } = await signCommand(
      {
        method: 'POST',
        path: '/api/action',
        body: { type: 'withdraw', id: 'n' },
        selection: { ticket, shortcut: 'DEV-3' },
      },
      context,
      'discover',
      secret,
      async (key, delegate) => {
        const item = await read(key)
        if (problem === 'denied' && delegate && key === 'DEV-2')
          return undefined
        if (problem === 'changed' && key === 'DEV-1')
          item.fields.assignee.accountId = 'other'
        if (problem === 'reused') {
          if (key === 'DEV-1') item.id = 'new'
          if (key === 'DEV-2')
            item.fields.issuelinks[0]!.inwardIssue = { id: 'new', key: 'DEV-1' }
        }
        if (problem === 'blocked alternative' && key === 'DEV-3')
          item.fields.issuelinks = issue(2).fields.issuelinks
        return item
      },
    )
    const cmd = JSON.parse(json)
    assert.equal(cmd.issues.length, problem === 'blocked alternative' ? 2 : 0)
    assert.equal(cmd.body.type, 'withdraw')
  }
})
test('solo rehearsal has two signed role choices only on work owned by that account', async () => {
  const solo = async (key: string) =>
    issue(key === 'DEV-1' ? 1 : 2, context.actor)
  const picker = await discoverWork(context, secret, async () => ({
    issues: await Promise.all(['DEV-1', 'DEV-2'].map(solo)),
  }))
  assert.equal(picker.mode, 'select')
  assert.deepEqual(
    picker.pairs.map((p) => [p.role, p.solo]),
    [
      ['maya', true],
      ['sam', true],
    ],
  )
  const ids = new Set<string>()
  for (const pair of picker.pairs) {
    const { json } = await signCommand(
      { ...request, selection: { ticket: pair.ticket } },
      context,
      'discover',
      secret,
      async (key, user) => {
        assert.equal(user, undefined)
        return solo(key)
      },
    )
    const command = JSON.parse(json)
    assert.equal(command.role, pair.role)
    assert.deepEqual(command.names, { maya: 'DEV-1', sam: 'DEV-2' })
    assert.equal(command.issues.length, 2)
    ids.add(command.bindingId)
  }
  assert.equal(ids.size, 1)
})
