import assert from 'node:assert/strict'
import { test } from 'node:test'
import { migrate, openDatabase } from '../database/store'
import {
  availableForAdmission,
  balance,
  demoFunding,
  meter,
  reserve,
  settle,
  standupOwner,
} from './budget'

test('team usage belongs to the organizer’s daily reserve exactly once', async (t) => {
  const config = {
    ...demoFunding({ OPENAI_API_KEY: 'mock' })!,
    person: 2_000_000,
  }
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const today = Date.UTC(2026, 11, 16)
  const tomorrow = today + 86400000
  await db.tx(async (q) => {
    const team = { owner: standupOwner, space: 'first', id: 'standup/1' }
    const user = { owner: 'maya', space: 'second', id: 'call/1' }
    const available = (owner: string) =>
      availableForAdmission(q, config, owner, today)
    assert.equal(await available(team.owner), 250000)
    await reserve(q, team, today, await available(team.owner), 250000)
    assert.equal(await available(team.owner), 0)
    assert.equal(await available(user.owner), 1750000)
    await reserve(q, user, today, await available(user.owner), 1750000)
    await meter(q, team, 'result', 100000)
    await settle(q, team)
    assert.equal(await available(user.owner), 0)
    assert.equal(await available(team.owner), 150000)
    assert.equal(await balance(q, config, team.owner, tomorrow), 150000)
    assert.equal(await balance(q, config, user.owner, tomorrow), 0)
  })
})
