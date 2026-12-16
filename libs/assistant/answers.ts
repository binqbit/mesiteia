import { questions, type ColleagueTopic } from '../common/colleagues'
import { facts } from './memory'

const subjects: Record<Exclude<ColleagueTopic, 'availability'>, string[]> = {
  status: Object.values(facts),
  format: [facts.stable, facts.changing],
  cursor: [facts.fixed, facts.moving, facts.unsettled],
  staging: [facts.pending, facts.risk],
  adapter: [facts.mock, facts.noMock],
  blockers: [
    facts.blocked,
    facts.help,
    facts.changing,
    facts.moving,
    facts.unsettled,
    facts.noMock,
    facts.pending,
    facts.risk,
  ],
}
const availability =
  /^Unavailable on (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\.$/

export function answerQuestion(
  topic: ColleagueTopic,
  allowed: ReadonlySet<string>,
): { answer: string; followUp?: string; evidence: string[] } {
  const matching =
    topic === 'availability'
      ? [...allowed].filter((f) => availability.test(f))
      : subjects[topic].filter((f) => allowed.has(f))
  for (const [yes, no, clarify] of [
    [facts.stable, facts.changing, questions.format],
    [facts.fixed, facts.moving, questions.cursor],
    [facts.fixed, facts.unsettled, questions.cursor],
    [facts.mock, facts.noMock, questions.adapter],
    [facts.done, facts.working, questions.status],
    [facts.done, facts.blocked, questions.status],
    [facts.done, facts.help, questions.status],
    [facts.ready, facts.blocked, questions.status],
  ]) {
    if (matching.includes(no) && allowed.has(yes))
      return {
        answer: 'These updates conflict. Please confirm the latest position.',
        evidence: [yes, no],
        followUp: clarify,
      }
  }
  if (!matching.length)
    return {
      answer: 'I don’t have a confirmed answer to share.',
      evidence: [],
      followUp: questions[topic],
    }
  return { answer: matching.join(' '), evidence: matching }
}
