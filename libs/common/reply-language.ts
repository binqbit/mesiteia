import { meeting, messages } from './reply-phrases'

type Locale = 0 | 1
const weekdays: Record<string, [string, string]> = {
  Monday: ['у понеділок', 'в понедельник'],
  Tuesday: ['у вівторок', 'во вторник'],
  Wednesday: ['у середу', 'в среду'],
  Thursday: ['у четвер', 'в четверг'],
  Friday: ['у п’ятницю', 'в пятницу'],
  Saturday: ['у суботу', 'в субботу'],
  Sunday: ['у неділю', 'в воскресенье'],
}
const labels: Record<string, [string, string]> = {
  Today: ['Сьогодні', 'Сегодня'],
  Yesterday: ['Учора', 'Вчера'],
  Preferences: ['Вподобання', 'Предпочтения'],
  Note: ['Нотатка', 'Заметка'],
  Call: ['Дзвінок', 'Звонок'],
  Assignment: ['Доручення', 'Поручение'],
  Chat: ['Чат', 'Чат'],
}
const jiraKey = /^[A-Z][A-Z0-9_]*-\d+ · /

// In the notebook and calendar translate the frame only. A person may have
// dictated the exact English text of a work update as part of a private note.
function memory(reply: string, locale: Locale) {
  const permitted = 'Here’s the exact wording I can use in standup. '
  if (reply.startsWith(permitted))
    return (
      ['На дейліку можу сказати «', 'На дейлике могу сказать «'][locale] +
      reply.slice(permitted.length) +
      '»'
    )
  const source = /^From your (latest notes|last (1|7|30) days?) — /u.exec(reply)
  if (source) {
    const period = source[2]
    const label = !period
      ? ['З останніх нотаток', 'Из последних заметок']
      : period === '1'
        ? ['За останню добу', 'За последние сутки']
        : ['За останні ' + period + ' днів', 'За последние ' + period + ' дней']
    return label[locale] + ' — ' + reply.slice(source[0].length)
  }
  const file =
    /^These lines look relevant\. (.*)\nI haven’t saved the file\.$/su.exec(
      reply,
    )
  if (file)
    return (
      ['Ось доречні рядки. ', 'Вот подходящие строки. '][locale] +
      file[1] +
      ['\nФайл не збережено.', '\nФайл не сохранён.'][locale]
    )
  if (
    /^(?:Today|Yesterday|Preferences|Note|Call|Assignment|Chat|\d{4}-\d{2}-\d{2}) · /u.test(
      reply,
    )
  )
    return reply.replace(
      /^(?:(Today|Yesterday) · )?(Preferences|Note|Call|Assignment|Chat|Today|Yesterday)(?= · )/gmu,
      (_, day: string | undefined, label: string) =>
        (day ? labels[day][locale] + ' · ' : '') + labels[label][locale],
    )
}

// Only called on an agent's constrained work effects. Never apply sentence
// substitutions to a name, issue summary, file or private note.
function answer(text: string, locale: Locale) {
  if (Object.hasOwn(messages, text)) return messages[text][locale]
  const parts = text.split(/(?<=\.) /u).map((fact) => {
    if (Object.hasOwn(messages, fact)) return messages[fact][locale]
    const day = /^Unavailable on (\w+)\.$/u.exec(fact)?.[1]
    if (day && Object.hasOwn(weekdays, day))
      return (
        ['Немає вільного часу ', 'Нет свободного времени '][locale] +
        weekdays[day][locale] +
        '.'
      )
    return undefined
  })
  return parts.every(Boolean) ? parts.join(' ') : text
}

function step(line: string, locale: Locale): string {
  if (Object.hasOwn(meeting, line)) return meeting[line][locale]
  if (Object.hasOwn(messages, line)) return messages[line][locale]
  const question = /^(.+) · ([^·]+)$/u.exec(line)
  if (question && !jiraKey.test(line) && Object.hasOwn(meeting, question[2]))
    return question[1] + ' · ' + meeting[question[2]][locale]
  const work = /^(Finish|Take) ([A-Z][A-Z0-9_]*-\d+ · .+)$/u.exec(line)
  if (work)
    return (
      (work[1] === 'Finish' ? 'Заверши ' : ['Візьми ', 'Возьми '][locale]) +
      work[2]
    )
  const dependency =
    /^Check whether ([A-Z][A-Z0-9_]*-\d+) still blocks ([A-Z][A-Z0-9_]*-\d+)\.$/u.exec(
      line,
    )
  if (dependency)
    return locale === 0
      ? `Перевір, чи ${dependency[1]} досі блокує ${dependency[2]}.`
      : `Проверь, блокирует ли ${dependency[1]} всё ещё ${dependency[2]}.`
  const sample = /^Use sample responses for ([A-Z][A-Z0-9_]*-\d+)\.$/u.exec(
    line,
  )
  if (sample)
    return (
      ['Використай приклади відповідей для ', 'Используй примеры ответов для '][
        locale
      ] +
      sample[1] +
      '.'
    )
  const deadline = /^Revisit by (\d{4}-\d{2}-\d{2} \d\d:\d\d UTC\.)$/u.exec(
    line,
  )
  if (deadline)
    return ['Переглянь план до ', 'Пересмотри план до '][locale] + deadline[1]
  const away =
    /^(?:Keep your time free|Plan around (.+)’s availability)\. Unavailable on (\w+)\.$/u.exec(
      line,
    )
  if (away && Object.hasOwn(weekdays, away[2])) {
    const when = weekdays[away[2]][locale]
    return away[1]
      ? ['Плануй з урахуванням відсутності ', 'Планируй с учётом отсутствия '][
          locale
        ] +
          away[1] +
          ' ' +
          when +
          '.'
      : ['Не плануй роботу ', 'Не планируй работу '][locale] + when + '.'
  }
  return line
}

// This is a presentation step for built-in responses. Keep the stored
// contribution, grant, task and plan identity independent of language.
export function localReply(
  reply: string,
  language: string | undefined,
): string {
  if (language !== 'uk' && language !== 'ru') return reply
  const locale = language === 'uk' ? 0 : 1
  const record = memory(reply, locale)
  if (record) return record
  const hello =
    /^Hi (.+)\. What’s on your mind\? You can tell me about a blocker or ask about your next task\.$/u.exec(
      reply,
    )
  if (hello)
    return (
      ['Привіт, ', 'Привет, '][locale] +
      hello[1] +
      [
        '! Про що поговоримо? Розкажи, що заважає, або запитай про наступне завдання.',
        '! О чём поговорим? Расскажи, что мешает, или спроси о следующей задаче.',
      ][locale]
    )
  const agent = /^(.+)’s assistant replied, “(.+)”$/u.exec(reply)
  if (agent)
    return (
      ['Асистент ', 'Ассистент '][locale] +
      agent[1] +
      [' відповідає «', ' отвечает «'][locale] +
      answer(agent[2], locale) +
      '»'
    )
  const received =
    /^(.+)’s assistant has your acknowledgement\. Jira is unchanged\.$/u.exec(
      reply,
    )
  if (received)
    return (
      ['Асистент ', 'Ассистент '][locale] +
      received[1] +
      [
        ' отримав твоє підтвердження. У Jira нічого не змінилося.',
        ' получил твоё подтверждение. В Jira ничего не изменилось.',
      ][locale]
    )
  const cursor = 'Is the pagination cursor settled too?'
  if (reply.startsWith('I saved a note.') && reply.endsWith(cursor))
    return (
      step(reply.slice(0, -cursor.length).trimEnd(), locale) +
      ' ' +
      messages[cursor][locale]
    )
  const lines = reply.split('\n')
  if (lines.length === 1) {
    const facts = answer(reply, locale)
    if (facts !== reply) return facts
  }
  if (lines.every((line) => jiraKey.test(line)))
    return ['Твої завдання в Jira', 'Твои задачи в Jira'][locale] + '\n' + reply
  // A model-written summary can also contain a line that resembles a
  // built-in fact. Only known report headings and issue lists introduce steps.
  if (
    lines.length > 1 &&
    !jiraKey.test(lines[0]) &&
    !Object.hasOwn(meeting, lines[0])
  )
    return reply
  return lines.map((line) => step(line, locale)).join('\n')
}
