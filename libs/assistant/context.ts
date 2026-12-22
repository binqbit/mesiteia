import type { PersonalContext } from '../common/context'
import type { State } from '../common/contract'
import type { Space } from './standup'
import { localDay, range, shift } from './calendar'
import { selectPeriod } from './periods'
import { ownerZone } from './scheduling'
import { midnight, periods, refresh } from '../database/periods'
import type { Query } from '../database/store'
import { personalMemories } from '../database/personal'
import { authorized } from './standup'
import { Refusal } from './workspace'

export async function personalContext(
  q: Query,
  space: string,
  s: Space,
  state: State,
  at: number,
  selected?: string,
): Promise<PersonalContext> {
  const { role } = state
  const timeZone = ownerZone(s, role)
  const today = localDay(at, timeZone),
    day = selected ?? today
  if (day > today) throw new Refusal('Choose a date up to today.')
  await refresh(q, space, s, role, at)
  const prior = shift(range(day, 'month').start, -1)
  const snapshots = await periods(
    q,
    space,
    role,
    range(prior, 'month').start,
    range(day, 'week').end,
  )
  const from = midnight(day, timeZone),
    until = midnight(shift(day, 1), timeZone)
  const chat = await q<{ id: string; created: string; summary: string }>(
    `
    SELECT id,created,summary FROM chat_memories WHERE space=$1 AND role=$2 AND created>=$3 AND created<$4
    ORDER BY created DESC,id DESC`,
    [space, role, from, until],
  )
  const learned = await q<{ learned: string[] }>(
    `SELECT learned FROM memory_periods
    WHERE space=$1 AND role=$2 AND end_day<=$3 AND learned<>'[]'::jsonb ORDER BY end_day DESC LIMIT 8`,
    [space, role, day],
  )
  const durable = state.notes
    .filter(
      (n) =>
        Date.parse(n.updatedAt) < until &&
        /prefer|usually|always|routine|work hours|call me|віддаю перевагу|зазвичай|завжди|подобається/iu.test(
          n.text,
        ),
    )
    .map((n) => n.text.slice(0, 260))
  const result: PersonalContext = {
    timeZone,
    today: selectPeriod(snapshots, day, 'day', today),
    yesterday: selectPeriod(snapshots, shift(day, -1), 'day', today),
    week: selectPeriod(snapshots, day, 'week', today),
    month: selectPeriod(snapshots, day, 'month', today),
    previousMonth: selectPeriod(snapshots, prior, 'month', today),
    chat: chat.map((c) => ({
      id: c.id,
      at: new Date(Number(c.created)).toISOString(),
      summary: c.summary,
    })),
    longTerm: [
      ...new Set([...durable, ...learned.flatMap((p) => p.learned)]),
    ].slice(0, 8),
  }
  const owner = s.siteOwners?.[role]
  if (!selected && owner && state.mode === 'LIVE' && authorized(state))
    result.personal = await personalMemories(q, owner, at)
  // Resolve revocable team facts each time and never archive them as personal data.
  const report = state.standups[0]
  if (!selected && report?.status === 'ready') {
    // An inbox request belongs to this recipient only, even in a briefing.
    // Expire the rendered copy as soon as any of its sources expires.
    const incoming = (state.exchanges ?? [])
      .filter((x) => x.to === role && (x.followUp || x.intent === 'accepted'))
      .slice(0, 3)
    result.briefingUntil = [
      report.validUntil,
      ...incoming.map((x) => x.validUntil),
    ].sort()[0]
    result.briefing = [
      ...new Set([
        report.recap,
        ...(report.meeting?.openQuestions ?? [])
          .filter((x) => x.role === role)
          .map((x) => x.question),
        ...incoming.map(
          (x) => state.names[x.from] + ' · ' + (x.followUp ?? x.question),
        ),
        ...(report.plan.decision === 'declined'
          ? []
          : [report.plan.title, ...report.plan.steps]),
      ]),
    ]
  }
  return result
}

function recent(text: string, limit: number) {
  if (text.length <= limit) return text
  const end = text.slice(-limit)
  const split = end.indexOf('\n')
  return '…' + (split > 0 && split < limit / 2 ? end.slice(split + 1) : end)
}

export function workingMemory(c: PersonalContext, state: State) {
  const compact = (p: PersonalContext['today'], limit: number) =>
    p.summary ? { from: p.start, text: recent(p.summary, limit) } : undefined
  return {
    localDay: c.today.start,
    timeZone: c.timeZone,
    briefingUntil: c.briefingUntil,
    today: compact(c.today, 430),
    yesterday: compact(c.yesterday, 520),
    currentMonth: compact(c.month, 270),
    previousMonth: compact(c.previousMonth, 270),
    preferences: c.longTerm.slice(0, 3).map((x) => x.slice(0, 120)),
    personal: c.personal
      ?.slice(0, 5)
      .map(({ detail, until }) => ({ detail, until })),
    morning: c.briefing?.join(' ').slice(0, 520),
    messages: state.exchanges
      ?.slice(0, 2)
      .map((x) => [
        x.from === state.role ? 'to' : 'from',
        state.names[x.from === state.role ? x.to : x.from].slice(0, 45),
        x.validUntil,
        x.question,
        x.answer.slice(0, 130),
      ]),
  }
}

export function periodReply(
  text: string,
  context: PersonalContext,
  followUp = false,
) {
  const value = text.trim().toLowerCase()
  if (
    followUp &&
    /^(?:morning|where did we leave off|на чому ми зупинились|на чём мы остановились)[.!? ]*$/u.test(
      value,
    )
  )
    return
  if (
    /^(?:good morning|morning|доброго ранку|добрий ранок|доброе утро|что (?:там )?(?:было )?на дейлике|what happened (?:at|in) (?:the )?standup|що (?:там )?(?:було )?на дейліку)[!.? ]*$/u.test(
      value,
    ) &&
    context.briefing
  )
    return context.briefing.join('\n')
  if (
    /^(?:what do you (?:remember|know)(?: about me)?|where did we leave off|що ти (?:знаєш|пам[’']?ятаєш)(?: про мене)?|на чому ми зупинились|что ты (?:знаешь|помнишь)(?: обо мне| про меня)?|на чём мы остановились)[!.? ]*$/u.test(
      value,
    )
  ) {
    const highlights = [
      context.today.summary && 'Today · ' + recent(context.today.summary, 570),
      context.yesterday.summary &&
        'Yesterday · ' + recent(context.yesterday.summary, 460),
      context.personal?.length
        ? 'Across my projects · ' +
          context.personal
            .slice(0, 4)
            .map((x) => x.detail)
            .join(' · ')
        : '',
      context.longTerm.length
        ? 'Preferences · ' + context.longTerm.slice(0, 3).join(' ')
        : '',
    ].filter(Boolean)
    if (highlights.length) return highlights.join('\n')
    if (context.month.summary || context.previousMonth.summary)
      return recent(context.month.summary || context.previousMonth.summary, 950)
    // An older explicit note may be the only surviving source.
  }
  const subject = value.replace(
    /^(?:що (?:у нас |ми )?(?:було|обговорювали)|что (?:у нас |мы )?(?:было|обсуждали)|покажи(?: мені| мне)?|what (?:did we discuss|happened)|підсумок за|итоги за|show(?: me)?|give me) /u,
    '',
  )
  // “Today” can be the answer to the assistant's question. During a
  // conversation, only an explicit request should read back a period.
  const summary = /\b(?:summary|recap)[.!? ]*$/.test(value)
  if (
    subject === value &&
    !summary &&
    (followUp || /^what(?:'s| is) /.test(value))
  )
    return
  const label = subject
    .replace(/^(?:за |підсумок за |итоги за )/u, '')
    .replace(/^(?:минулий місяць|прошлый месяц)/u, 'last month')
    .replace(/^эту неделю/u, 'this week')
    .replace(/^этот месяц/u, 'this month')
    .replace(/^цей (тиждень|місяць)/u, '$1')
  const kind =
    /^(?:what(?:'s| is) )?(?:my |the )?(daily|weekly|monthly|today|yesterday|this week|this month|last month|вчора|учора|сьогодні|тиждень|місяць|месяц|неделя|вчера|сегодня)(?:'s)?(?: summary| recap)?[.!? ]*$/u.exec(
      label,
    )?.[1]
  if (!kind) return
  const period =
    kind === 'last month'
      ? context.previousMonth
      : /month|місяць|месяц/.test(kind)
        ? context.month
        : /week|тиждень|неделя/.test(kind)
          ? context.week
          : /yesterday|вчора|учора|вчера/.test(kind)
            ? context.yesterday
            : context.today
  return period.summary || 'Nothing was saved for that period.'
}
