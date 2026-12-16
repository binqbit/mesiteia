import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { validateLiveSettings } from './live-settings'

const appId = randomUUID()
const valid = {
  FORGE_APP_ID: 'ari:cloud:ecosystem::app/' + appId,
  FORGE_ENVIRONMENT_ID:
    'ari:cloud:ecosystem::environment/' + appId + '/' + randomUUID(),
  MESITEIA_API_ORIGIN: 'https://api.mesiteia.dev',
  MESITEIA_JIRA_BINDING: 'discover',
  FORGE_BRIDGE_SIGNING_KEY: randomBytes(32).toString('base64'),
}

test('both discovery and a valid fixed team can start a configured LIVE API', () => {
  validateLiveSettings(valid)
  validateLiveSettings({
    ...valid,
    MESITEIA_JIRA_BINDING: JSON.stringify({
      cloudId: 'cloud',
      maya: 'a',
      sam: 'b',
      search: 'DEV-1',
      adapter: 'DEV-2',
    }),
  })
})

test('LIVE refuses missing and inconsistent settings before opening a database or port', () => {
  for (const name of Object.keys(valid)) {
    for (const value of [undefined, 'confidential-incorrect-value']) {
      assert.throws(
        () => validateLiveSettings({ ...valid, [name]: value }),
        (e: Error) =>
          e.message.includes(name) && !e.message.includes('confidential'),
      )
    }
  }
  assert.throws(
    () =>
      validateLiveSettings({
        ...valid,
        FORGE_ENVIRONMENT_ID: valid.FORGE_ENVIRONMENT_ID.replace(
          appId,
          randomUUID(),
        ),
      }),
    /FORGE_ENVIRONMENT_ID/,
  )
})
