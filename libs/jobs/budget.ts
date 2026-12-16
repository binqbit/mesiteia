import type { Query } from '../database/store'
import { Refusal } from '../assistant/workspace'

function usd(value?: string) {
  if (!value || !/^\d{1,6}(?:\.\d{1,6})?$/.test(value))
    throw Error('Missing or invalid AI allowance')
  return Math.round(Number(value) * 1000000)
}
export function funding(env: NodeJS.ProcessEnv) {
  if (env.OPENAI_CHAT !== 'true' && env.OPENAI_VOICE !== 'true') return
  if (!env.OPENAI_API_KEY?.trim()) throw Error('AI enabled without a key')
  const daily = usd(env.OPENAI_DAILY_USD),
    standup = usd(env.OPENAI_STANDUP_USD)
  const fund = usd(env.OPENAI_FUND_USD),
    person = usd(env.OPENAI_PERSON_USD)
  if (!person || !standup || !fund || standup >= daily || standup >= fund)
    throw Error('Invalid AI allowances')
  return {
    key: env.OPENAI_API_KEY,
    chat: env.OPENAI_CHAT === 'true',
    voice: env.OPENAI_VOICE === 'true',
    daily,
    standup,
    fund,
    person,
  }
}
// Only the standalone demo has a preset budget. Hosted and Compose deployments
// require explicit capability flags and limits supplied by their operator.
export function demoFunding(env: NodeJS.ProcessEnv) {
  if (!env.OPENAI_API_KEY?.trim()) return funding(env)
  return funding({
    ...env,
    OPENAI_VOICE: env.OPENAI_VOICE ?? 'true',
    OPENAI_CHAT: env.OPENAI_CHAT ?? 'true',
    OPENAI_FUND_USD: env.OPENAI_FUND_USD ?? '2',
    OPENAI_DAILY_USD: env.OPENAI_DAILY_USD ?? '2',
    OPENAI_PERSON_USD: env.OPENAI_PERSON_USD ?? '1.50',
    OPENAI_STANDUP_USD: env.OPENAI_STANDUP_USD ?? '0.25',
  })
}
export type Funding = NonNullable<ReturnType<typeof funding>>
export interface Allocation {
  space: string
  owner: string
  id: string
}
const day = (at: number) => Math.floor(at / 86400000)

// One deployment has one organizer. Changing the Jira binding must never reset the fund.
// A dedicated principal keeps team jobs out of every person's daily total.
export const standupOwner = 'organizer/standup'
export async function balance(
  q: Query,
  config: Funding,
  owner: string,
  at: number,
) {
  const [row] = await q(
    `SELECT SUM(GREATEST(reserved,cost)) AS total,
    SUM(GREATEST(reserved,cost)) FILTER (WHERE day=$1) AS daily,
    SUM(GREATEST(reserved,cost)) FILTER (WHERE day=$1 AND owner=$2) AS personal,
    SUM(GREATEST(reserved,cost)) FILTER (WHERE day=$1 AND owner=$3) AS team
    FROM spending`,
    [day(at), owner, standupOwner],
  )
  const total = Math.min(
    config.fund - Number(row.total),
    config.daily - Number(row.daily),
  )
  // Paid standups already count against both caps. Protect only what is left
  // in today's team reserve, avoiding a second deduction for the same receipt.
  const remaining = Math.max(0, config.standup - Number(row.team))
  if (owner === standupOwner) return Math.max(0, Math.min(total, remaining))
  return Math.max(
    0,
    Math.min(total - remaining, config.person - Number(row.personal)),
  )
}
export async function availableForAdmission(
  q: Query,
  config: Funding,
  owner: string,
  at: number,
) {
  await q('SELECT id FROM installation WHERE id=1 FOR UPDATE')
  return balance(q, config, owner, at)
}

export async function reserve(
  q: Query,
  a: Allocation,
  at: number,
  available: number,
  amount: number,
) {
  if (available < amount)
    throw new Refusal(
      'There is too little allowance for this request. Manual notes and standup are still available.',
    )
  const created = await q(
    'INSERT INTO spending(space,id,owner,day,reserved) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id',
    [a.space, a.id, a.owner, day(at), amount],
  )
  if (!created.length) throw new Refusal('This request was already received.')
}
export async function meter(
  q: Query,
  a: Allocation,
  responseId: string,
  cost: number,
) {
  if (!Number.isSafeInteger(cost) || cost < 0) throw Error('Invalid usage')
  const added = await q(
    'INSERT INTO usage_events(space,id,response,cost) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id',
    [a.space, a.id, responseId, cost],
  )
  if (added.length)
    await q('UPDATE spending SET cost=cost+$3 WHERE space=$1 AND id=$2', [
      a.space,
      a.id,
      cost,
    ])
  const [row] = await q(
    'SELECT cost,reserved FROM spending WHERE space=$1 AND id=$2',
    [a.space, a.id],
  )
  return Number(row.reserved) - Number(row.cost)
}
export async function settle(q: Query, a: Allocation) {
  await q('UPDATE spending SET reserved=0 WHERE space=$1 AND id=$2', [
    a.space,
    a.id,
  ])
}

// Integer microdollars. Cached tokens form part of the total input count.
export function textCost(input: number, output: number, cached = 0) {
  return Math.ceil(
    ((input - cached) * 750 + cached * 75 + output * 4500) / 1000,
  )
}
