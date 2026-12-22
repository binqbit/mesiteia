import assert from 'node:assert/strict'
import { test } from 'node:test'
import { localReply } from '../common/reply-language'
import { acknowledgements, questions } from '../common/topics'
import { colleagueMessage } from './colleagues'
import { interpretLocal } from './conversation'
import { facts } from './memory'
import { begin, finish, newSpace, sampleViewer } from './standup'
import { control, view } from './workspace'

const at = Date.UTC(2026, 11, 16, 8)
const maya = sampleViewer('maya')
const sam = sampleViewer('sam')
const state = view(newSpace(at, 'TEST'), maya, at)

test('local dictation strips only the request and preserves mixed-language content', () => {
  const note = 'DEV-42 · Work is blocked. Перевір release v2.'
  for (const text of [
    'Запам’ятай, що ' + note,
    'Будь ласка, запиши: ' + note,
    'Запиши, пожалуйста, ' + note,
    'Пожалуйста, запомни, что ' + note,
    'Remember that ' + note,
  ]) {
    assert.deepEqual(interpretLocal(state, { type: 'message', text }, at), {
      memory: note,
    })
  }
  for (const text of [
    'Не записуй це. Запам’ятай той факт.',
    'Не записывай разговор. I am blocked.',
  ]) {
    const result = interpretLocal(state, { type: 'message', text }, at)
    assert.ok('reply' in result)
    assert.match(localReply(result.reply, 'ru'), /Не буду сохранять/)
  }
})

test('the active language decides the local response independently of the last short turn', () => {
  const s = newSpace(at, 'TEST')
  const say = (text: string) =>
    control(s, maya, { type: 'message', text }, at).reply!
  for (const greeting of ['Hello', 'Привіт!', 'Доброе утро']) {
    const reply = say(greeting)
    assert.match(localReply(reply, 'uk'), /^Привіт, Maya!/)
    assert.match(localReply(reply, 'ru'), /^Привет, Maya!/)
    assert.equal(localReply(reply, 'en'), reply)
    assert.equal(localReply(reply, undefined), reply)
  }
  assert.match(localReply('I’ll continue in Ukrainian.', 'uk'), /українською/)
  assert.match(localReply('I’ll continue in Russian.', 'ru'), /на русском/)
  const saved = say('Запиши: Work is blocked.')
  assert.match(localReply(saved, 'uk'), /Нотатку збережено/)
  assert.match(localReply(say('Що робити далі?'), 'uk'), /Адаптеру потрібні/)
  assert.match(localReply(say('Что делать дальше?'), 'ru'), /Адаптеру нужны/)
  const list = localReply(say('Покажи мої завдання'), 'uk')
  assert.match(list, /^Твої завдання/)
  assert.match(list, /ALD-42 · Search API v2 \(In Progress\)/)
  assert.match(localReply(say('Покажи мои задачи'), 'ru'), /^Твои задачи/)
  const recall = localReply(say('Покажи мої нотатки'), 'uk')
  assert.match(recall, /^З останніх нотаток — Work is blocked\./)
  assert.equal(s.notes.maya[0].text, 'Work is blocked.')
  assert.match(
    localReply(say('What can you share?'), 'uk'),
    /«Work is blocked\./,
  )
})

test('translations preserve source material and unknown text, including literal task phrases', () => {
  const note = 'Work is blocked.'
  assert.equal(
    localReply('Today · Note · ' + note + '\nCall · ' + note, 'uk'),
    'Сьогодні · Нотатка · ' + note + '\nДзвінок · ' + note,
  )
  const file = interpretLocal(
    state,
    {
      type: 'message',
      text: 'Що таке курсор?',
      excerpt: 'Sample. Intro. Hello. Курсор пагінації',
    },
    at,
  )
  assert.ok('reply' in file)
  assert.match(
    localReply(file.reply, 'uk'),
    /^Ось доречні рядки. Курсор пагінації/,
  )
  const unknown = 'Release memo. Work is blocked.'
  assert.equal(
    localReply('Release memo.\nWork is blocked.', 'uk'),
    'Release memo.\nWork is blocked.',
  )
  assert.equal(localReply(unknown, 'ru'), unknown)
  assert.equal(localReply('constructor', 'uk'), 'constructor')
  assert.equal(localReply('Work is blocked.', 'fr'), 'Work is blocked.')
})

test('agent answers translate complete approved statements, even with multiple effects', () => {
  const s = newSpace(at, 'TEST')
  const answer = colleagueMessage(s, maya, 'Ask Sam about the adapter', at)!
  assert.match(
    localReply(answer.reply, 'uk'),
    /^Асистент Sam відповідає «Адаптер можна перевірити/,
  )
  assert.match(
    localReply(answer.exchange!.answer, 'ru'),
    /^Адаптер можно проверить/,
  )
  const status = Object.values(facts).join(' ') + ' Unavailable on Friday.'
  assert.doesNotMatch(localReply(status, 'uk'), /[A-Za-z]/)
  assert.match(localReply(status, 'ru'), /в пятницу/)
  for (const phrase of [
    ...Object.values(questions),
    ...Object.values(acknowledgements),
  ]) {
    assert.notEqual(localReply(phrase, 'uk'), phrase)
    assert.notEqual(localReply(phrase, 'ru'), phrase)
  }
})

test('morning plans retain issue keys, original issue labels, names and the exact deadline', () => {
  const s = newSpace(at, 'TEST')
  control(s, maya, { type: 'message', text: 'I will be away Friday.' }, at)
  assert.ok(finish(s, begin(s, at), at))
  const report = view(s, sam, at).standups[0]
  assert.equal(report.status, 'ready')
  const before = structuredClone(report)
  const morning = [report.recap, report.plan.title, ...report.plan.steps].join(
    '\n',
  )
  for (const language of ['uk', 'ru']) {
    const translated = localReply(morning, language)
    assert.match(translated, /ALD-37 · Finish search filters/)
    assert.match(translated, /ALD-51/)
    assert.match(translated, /Maya/)
    assert.match(translated, /2026-12-17 08:00 UTC/)
    assert.doesNotMatch(
      translated,
      /format|cursor|adapter|Plan around|Revisit|Unavailable/,
    )
  }
  assert.deepEqual(report, before)
})

test('the spoken and typed receipt distinguishes a live update from a private note in every local language', () => {
  const space = newSpace(at, 'LIVE')
  const say = (text: string) =>
    control(space, maya, { type: 'message', text }, at).reply!
  const update = say('The response format is stable.')
  assert.ok(space.notes.maya[0].sharedUntil)
  assert.match(
    localReply(update, 'en'),
    /team can now use this update.*withdraw.*pagination cursor/,
  )
  assert.match(
    localReply(update, 'uk'),
    /вже доступне команді.*відкликати.*курсор/,
  )
  assert.match(
    localReply(update, 'ru'),
    /уже доступно команде.*отозвать.*курсор/,
  )
  const withdrawal = say('Не згадуй про це на дейліку.')
  assert.equal(space.notes.maya[0].sharedUntil, undefined)
  assert.match(localReply(withdrawal, 'en'), /withdrew/)
  assert.match(localReply(withdrawal, 'uk'), /відкликано/)
  assert.match(localReply(withdrawal, 'ru'), /отозвано/)
  const note = say("Remember I am blocked. Don't pass this on.")
  assert.equal(space.notes.maya[0].sharedUntil, undefined)
  assert.match(localReply(note, 'en'), /between us/)
  assert.match(localReply(note, 'uk'), /між нами/)
  assert.match(localReply(note, 'ru'), /между нами/)
})

test('casual greetings and thanks stay social without a team or a named profile', () => {
  const s = newSpace(at, 'LIVE')
  const person = {
    ...maya,
    privateOnly: true as const,
    issues: [],
    names: { maya: 'You' },
  }
  const say = (text: string, language: string) =>
    localReply(
      control(s, person, { type: 'message', text }, at).reply!,
      language,
    )
  assert.equal(say('Привіт!', 'uk'), 'Привіт! Про що поговоримо?')
  assert.equal(say('Привіт, як справи?', 'uk'), 'Я тут, слухаю тебе. А ти як?')
  assert.equal(say('How are you?', 'ru'), 'Я здесь, слушаю тебя. А ты как?')
  assert.equal(say('Thank you!', 'uk'), 'Будь ласка.')
  assert.equal(say('Дякую!', 'en'), 'You’re welcome.')
  assert.match(say('Remember when we were kids?', 'en'), /haven’t saved/)
  assert.equal(s.notes.maya.length, 0)
})
