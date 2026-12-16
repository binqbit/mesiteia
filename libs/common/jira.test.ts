import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import {
  jiraBindingId,
  jiraRoster,
  readBridgeKey,
  readJiraBinding,
} from './jira'

const binding = {
  cloudId: 'site',
  maya: 'account-1',
  sam: 'account-2',
  search: 'DEV_TEAM-1',
  adapter: 'DEV_TEAM-2',
}

test('a changed participant, site or issue starts a separate private workspace', () => {
  const id = jiraBindingId(binding)
  const reordered = Object.fromEntries(Object.entries(binding).reverse())
  assert.equal(jiraBindingId(readJiraBinding(JSON.stringify(reordered))), id)
  for (const change of [
    { cloudId: 'other' },
    { maya: binding.sam, sam: binding.maya },
    { sam: 'account-3' },
    { search: 'DEV_TEAM-3' },
    { adapter: 'DEV_TEAM-3' },
    { filters: 'DEV_TEAM-3' },
    { shortcut: 'DEV_TEAM-3' },
  ])
    assert.notEqual(
      jiraBindingId(readJiraBinding(JSON.stringify({ ...binding, ...change }))),
      id,
    )
})

test('reject malformed and ambiguous Jira bindings', () => {
  for (const invalid of [
    undefined,
    null,
    [],
    'wrong shape',
    {},
    { ...binding, cloudId: ' ' },
    { ...binding, sam: binding.maya },
    { ...binding, search: 'dev-1' },
    { ...binding, adapter: 'OTHER-4' },
    { ...binding, filters: binding.search },
    { ...binding, shortcut: null },
    { ...binding, search: 'DEV_TEAM-0' },
    { ...binding, shortcuts: 'DEV_TEAM-5' },
  ])
    assert.throws(() => readJiraBinding(JSON.stringify(invalid)))
})

test('bridge key must be exactly 32 bytes of canonical base64', () => {
  const key = randomBytes(32)
  assert.deepEqual(readBridgeKey(key.toString('base64')), key)
  for (const invalid of [
    '',
    key.toString('base64') + '!',
    randomBytes(31).toString('base64'),
  ])
    assert.throws(() => readBridgeKey(invalid))
})

test('configured members get ordered roles and a change of account starts a new space', () => {
  const first = { accountId: 'account-3', name: ' Jo ' },
    second = { accountId: 'account-4', name: 'Ren' }
  const roster = (members: unknown) =>
    readJiraBinding(JSON.stringify({ ...binding, members }))
  const extended = roster([first, second])
  assert.deepEqual(
    jiraRoster(extended).map((p) => [p.role, p.accountId, p.name]),
    [
      ['maya', binding.maya, undefined],
      ['sam', binding.sam, undefined],
      ['member-1', first.accountId, 'Jo'],
      ['member-2', second.accountId, 'Ren'],
    ],
  )
  const original = jiraBindingId(binding)
  const id = jiraBindingId(extended)
  assert.equal(jiraBindingId(roster([])), original)
  assert.notEqual(id, original)
  assert.notEqual(id, jiraBindingId(roster([first])))
  assert.notEqual(id, jiraBindingId(roster([second, first])))
  assert.notEqual(
    id,
    jiraBindingId(roster([first, { ...second, accountId: 'account-5' }])),
  )
  assert.equal(
    id,
    jiraBindingId(roster([{ ...first, name: 'Jordan' }, second])),
  )
})

test('reject duplicate principals, forged member roles and malformed team lists', () => {
  const first = { accountId: 'account-3', name: 'Jo' }
  for (const members of [
    null,
    {},
    [null],
    [first, first],
    [{ ...first, accountId: binding.maya }],
    [{ ...first, accountId: binding.sam }],
    [{ ...first, role: 'sam' }],
    [{ ...first, accountId: 'x y' }],
    [{ ...first, accountId: 'x\0' }],
    [{ ...first, name: ' ' }],
    [{ ...first, name: 'Jo\nRen' }],
    [{ ...first, name: 'A'.repeat(257) }],
    [{ name: 'Jo' }],
    [{ accountId: 'unknown' }],
    [first, 42],
  ])
    assert.throws(() =>
      readJiraBinding(JSON.stringify({ ...binding, members })),
    )
})
