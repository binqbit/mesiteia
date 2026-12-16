import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { manifestEnvironment } from '../../../libs/common/forge-environment.mjs'

const configured = {
  FORGE_APP_ID: `ari:cloud:ecosystem::app/${randomUUID()}`,
  MESITEIA_API_ORIGIN: 'https://jira-api.mesiteia.dev',
}

test('local checks allow inert defaults without overwriting supplied settings', () => {
  const defaults = manifestEnvironment({}, false)
  assert.equal(defaults.MESITEIA_API_ORIGIN, 'https://example.invalid')
  assert.deepEqual(manifestEnvironment(configured, false), configured)
  assert.deepEqual(manifestEnvironment(configured, true), configured)
  assert.throws(() => manifestEnvironment(defaults, true), /FORGE_APP_ID/)
})

test('production requires a full app ARI distinct from the local example', () => {
  for (const FORGE_APP_ID of [
    undefined,
    '',
    randomUUID(),
    'ari:cloud:ecosystem::app/replace-me',
    'ari:cloud:ecosystem::app/00000000-0000-0000-0000-000000000000',
    manifestEnvironment({}, false).FORGE_APP_ID,
  ]) {
    assert.throws(
      () => manifestEnvironment({ ...configured, FORGE_APP_ID }, true),
      /FORGE_APP_ID/,
    )
  }
})

test('production rejects local, reserved and malformed origins without printing them', () => {
  for (const MESITEIA_API_ORIGIN of [
    undefined,
    '',
    'http://api.mesiteia.dev',
    'https://example.invalid',
    'https://api.example.com',
    'https://localhost',
    'https://api.localhost',
    'https://api.internal',
    'https://api',
    'https://127.0.0.1',
    'https://[::1]',
    'https://192.168.1.1',
    'https://user:secret@api.mesiteia.dev',
    'https://bad_host.mesiteia.dev',
    'https://api.mesiteia.dev/',
    'https://api.mesiteia.dev/forge/commands',
    'https://api.mesiteia.dev?key=secret',
    'https://api.mesiteia.dev#secret',
  ]) {
    assert.throws(
      () => manifestEnvironment({ ...configured, MESITEIA_API_ORIGIN }, true),
      (error: Error) =>
        error.message.includes('MESITEIA_API_ORIGIN') &&
        !error.message.includes('secret'),
    )
  }
})
