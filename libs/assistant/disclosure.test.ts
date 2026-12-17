import test from 'node:test'
import assert from 'node:assert/strict'
import { latestCandidates, releaseCandidates } from './disclosure'
import { facts, preview } from './memory'
import { control, view } from './workspace'
import { finish, newSpace, sampleViewer } from './standup'

test('an explicit correction wins in a single message, separate turns and reordered model proposals', () => {
  const setup = 'The response format is stable.'
  const change = 'The cursor will change.'
  const fix = 'Actually, the cursor is fixed.'
  for (const text of [
    [setup, change, fix].join(' '),
    'The JSON response structure is frozen. Our page token won’t change.',
    'The JSON response structure is frozen. The cursor will change actually the cursor is fixed.',
    'Формат відповіді стабільний. Курсор зафіксовано.',
    'Структура відповіді зафіксована. Курсор зміниться, точніше курсор зафіксовано.',
  ]) {
    const expected = [facts.stable, facts.fixed]
    assert.deepEqual(preview(text, 'maya'), expected, text)
    assert.deepEqual(releaseCandidates('maya', text), expected, text)
    assert.deepEqual(latestCandidates('maya', [text]), expected, text)
    assert.deepEqual(latestCandidates('maya', [setup, change, fix]), expected)
    assert.deepEqual(releaseCandidates('maya', text, [facts.moving]), [], text)
    assert.deepEqual(
      releaseCandidates('maya', text, [facts.moving, facts.fixed]),
      [facts.fixed],
      text,
    )
  }
  assert.deepEqual(
    releaseCandidates(
      'maya',
      'The cursor is fixed. Actually, the cursor will change.',
    ),
    [facts.moving],
  )
  assert.deepEqual(
    releaseCandidates(
      'sam',
      'I cannot use mocks. Correction, I can use mocks.',
    ),
    [facts.mock],
  )
  assert.deepEqual(
    releaseCandidates(
      'sam',
      'Можу працювати з моками. Насправді, не можу працювати з моками.',
    ),
    [facts.noMock],
  )
  assert.deepEqual(
    releaseCandidates('sam', 'I am blocked. Actually, my task is complete.'),
    [facts.done],
  )
})

test('equivalent Ukrainian updates and English paraphrases produce the same limited plan', () => {
  for (const [supply, need] of [
    [
      'Формат відповіді стабільний. Курсор зафіксовано.',
      'Я можу використовувати тестові дані.',
    ],
    [
      'The JSON response structure is frozen. Our page token won’t change.',
      'I can use sample responses.',
    ],
  ]) {
    const now = Date.now()
    const s = newSpace(now, 'LIVE')
    const provider = { ...sampleViewer('maya'), mode: 'LIVE' as const }
    const consumer = { ...sampleViewer('sam'), mode: 'LIVE' as const }
    control(s, provider, { type: 'message', text: supply }, now)
    control(s, consumer, { type: 'message', text: need }, now)
    const id = control(s, consumer, { type: 'standup' }, now).job!
    assert.ok(finish(s, id, now))
    assert.equal(
      view(s, consumer, now).standups[0].plan?.title,
      'Build the adapter with sample data',
    )
  }
})

test('privacy, uncertain claims, third-party speech and questions are checked before clause extraction', () => {
  for (const text of [
    'I am blocked. Actually, I am no longer blocked.',
    'У мене є блокер. Точніше, я вже не заблокований.',
    'The cursor will change. Actually, the cursor is fixed. Don’t pass this on.',
    'I am blocked, but keep that out of standup.',
    'I’m not sure. The JSON response structure is frozen.',
    'Did they say the cursor is fixed?',
    'The cursor is fixed, is the JSON response structure frozen',
    'The cursor will change. I might be wrong.',
    'Формат відповіді стабільний. Не згадуй це на дейліку.',
    'Чи курсор зафіксовано',
    'Я не впевнений. Курсор зафіксовано.',
    'Він каже, що курсор зафіксовано.',
  ])
    assert.deepEqual(releaseCandidates('maya', text), [], text)
})
