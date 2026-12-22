import { detectAll, supportedLanguages, toISO2 } from 'tinyld'
import type { LanguageState } from '../common/language'
export type { LanguageState } from '../common/language'

const names = new Intl.DisplayNames('en', {
  type: 'language',
  fallback: 'none',
})
export function languageName(code?: string) {
  return code && /^[a-z]{2}$/.test(code) ? names.of(code) : undefined
}

const aliases: Record<string, string> = {
  українською: 'uk',
  українську: 'uk',
  українській: 'uk',
  українськи: 'uk',
  украинском: 'uk',
  украинский: 'uk',
  украински: 'uk',
  російською: 'ru',
  російську: 'ru',
  російській: 'ru',
  російськи: 'ru',
  русском: 'ru',
  русский: 'ru',
  русски: 'ru',
  англійською: 'en',
  англійську: 'en',
  англійській: 'en',
  англійськи: 'en',
  английском: 'en',
  английский: 'en',
  английски: 'en',
  польською: 'pl',
  польську: 'pl',
  польском: 'pl',
  польский: 'pl',
  polsku: 'pl',
  німецькою: 'de',
  німецьку: 'de',
  немецком: 'de',
  немецкий: 'de',
  deutsch: 'de',
  іспанською: 'es',
  іспанську: 'es',
  испанском: 'es',
  испанский: 'es',
  español: 'es',
  французькою: 'fr',
  французьку: 'fr',
  французском: 'fr',
  французский: 'fr',
  français: 'fr',
  italiano: 'it',
  português: 'pt',
}
const languages = new Map<string, string>()
for (const code of supportedLanguages.map(toISO2)) {
  const name = languageName(code)
  if (!name) continue
  languages.set(name.toLowerCase(), code)
  const native = new Intl.DisplayNames(code, { type: 'language' }).of(code)
  if (native) languages.set(native.toLowerCase(), code)
}
for (const [word, code] of Object.entries(aliases)) languages.set(word, code)

function prose(text: string) {
  return text
    .normalize('NFKC')
    .replace(
      /```[\s\S]*?(?:```|$)|`[^`\n]*`|https?:\/\/\S+|\S+@\S+|^\s*>.*$/gimu,
      ' ',
    )
    .replace(
      /“[^”]*”|«[^»]*»|„[^“]*“|"[^"]*"|(?:^|[\s(])[‘'].*?['’](?=[\s).,!?]|$)/gu,
      ' ',
    )
    .replace(/[’‘]/gu, "'")
    .replace(/\s+/gu, ' ')
    .trim()
}

// A direct instruction or an unambiguous correction takes effect immediately.
// Asking for a translation or discussing a language does not set a preference.
const direct =
  /^(?:(?:switch|speak|talk|reply|respond|answer|continue|use|go back|keep speaking|keep going|stick|перейти|перейди|переходь|переходимо|переходим|перемкни мову|зміни мову|смени язык|переключи язык|перейдемо|перейдём|перейдем|переключись|переключися|переключайся|перемкнись|перемкнися|поговорим|поговоримо|поговорімо|розмовляй|розмовляти|розмовляймо|разговаривай|разговаривать|говори|говоріть|говорите|говорити|говорить|говоримо|спілкуйся|спілкуватис[ья]|спілкуємось|спілкуємося|спілкуймось|спілкуймося|общаться|общайся|общаемся|пообщаемся|поспілкуємося|поспілкуємось|відповідай|відповідайте|відповісти|відповідати|отвечай|отвечать|ответь|продовжуй|продовжимо|продовжувати|продолжай|продолжим|продолжить|продовжити|parle|réponds|habla|responde|sprich|antworte|mów) ){1,2}/u
const polite =
  /^(?:(?:please|from now on|now|ні|нє|нет|(?:я )?(?:ж )?(?:прошу|просив|просила|просил|попросив|попросила|попросил)|будь ласка|пожалуйста|тепер|теперь|тоді|тогда|далі|дальше|відтепер|давай(?:те)?|let's) )+/u
const question =
  /^(?:(?:can|could|would) (?:you|we)|(?:ти )?можеш|(?:ви )?можете|можна|можно|(?:ты )?можешь|(?:вы )?можете|(?:ми )?можемо|(?:мы )?можем) /u
const modifiers =
  /^(?:(?:to me|with me|to us|me|зі мною|з мною|со мной|мені|мне|краще|лучше|далі|дальше|please|будь ласка|пожалуйста|тепер|теперь|тільки|только|only) )+/u
const target =
  /^(?:to |in |на |по[- ]|en |auf |po )?([\p{L}]+)(?: мовою| мову| мові| языке| язык)?$/u
function namedLanguage(phrase: string) {
  const name = target.exec(phrase)?.[1]
  return name && languages.get(name)
}

function requestInClause(line: string) {
  // "No, English" is a correction. "No English" rules that language out.
  const correcting = /^no,/u.test(line.trim())
  const whole = line
    .trim()
    .replace(/^no,\s*/u, '')
    .replace(/,\s*/gu, ' ')
    .replace(
      /^(?:(?:а|та|окей|ок|ok|okay|добре|хорошо|ну|hey|well|так|да|слухай|слушай) )+/u,
      '',
    )
    .trim()
  const request = whole
    .replace(
      / (?:please|now|from now on|instead|пожалуйста|будь ласка|відтепер|ж)$/u,
      '',
    )
    .replace(
      /^(?:я )?хочу (?:щоб ти|чтобы ты) (?:говорив|говорила|говорил|розмовляв|розмовляла|відповідав|відповідала|отвечал|отвечала) /u,
      '',
    )
    .replace(polite, '')
    .replace(question, '')
    .replace(polite, '')
    .replace(modifiers, '')
    .replace(direct, '')
    .replace(modifiers, '')

  // Accept "not Russian, Ukrainian" and "Ukrainian, not Russian". Both
  // sides must be actual language names. Negation alone has no target.
  const correction =
    /^(?:не|not) ((?:на |in |по[- ])?[\p{L}]+(?: мовою| языке)?) (?:(?:а|but) )?(.+)$/u.exec(
      request,
    )
  if (correction && namedLanguage(correction[1]))
    return namedLanguage(correction[2])
  const contrast = /^(.+?) (?:а )?(?:не|not) (.+)$/u.exec(request)
  if (contrast && namedLanguage(contrast[2])) return namedLanguage(contrast[1])
  if (
    !correcting &&
    request === whole &&
    !/^(?:по[- ]|на |in |[\p{L}]+ською(?: мовою)?$)/u.test(request)
  )
    return
  return namedLanguage(request)
}

function requestedLanguage(clean: string) {
  let choice: string | undefined
  for (const line of clean.toLowerCase().split(/[.!?;]+/u)) {
    // A caller can correct us, then ask a question in the same breath.
    // Try only leading clauses and bound the work on punctuation-heavy input.
    const parts = line.split(/,\s*|\s+(?:і|и|and)\s+/u, 6)
    let language = requestInClause(line)
    for (let i = 1; !language && i < parts.length; i++) {
      if (/^(?:if|якщо|если) /u.test(parts[i])) break
      language = requestInClause(parts.slice(0, i).join(', '))
    }
    if (language) choice = language
  }
  return choice
}

const greetings = new Map([
  ['привіт', 'uk'],
  ['вітаю', 'uk'],
  ['добрий день', 'uk'],
  ['добрий вечір', 'uk'],
  ['доброго вечора', 'uk'],
  ['добрий ранок', 'uk'],
  ['доброго ранку', 'uk'],
  ['дякую', 'uk'],
  ['як справи', 'uk'],
  ['привет', 'ru'],
  ['здравствуйте', 'ru'],
  ['доброе утро', 'ru'],
  ['добрый день', 'ru'],
  ['добрый вечер', 'ru'],
  ['спасибо', 'ru'],
  ['как дела', 'ru'],
  ['hi', 'en'],
  ['hey', 'en'],
  ['hello', 'en'],
  ['thanks', 'en'],
  ['thanks a lot', 'en'],
  ['thank you', 'en'],
  ['thank you so much', 'en'],
  ['sounds good to me', 'en'],
  ['good morning', 'en'],
  ['hola', 'es'],
  ['bonjour', 'fr'],
  ['hallo', 'de'],
  ['ciao', 'it'],
  ['cześć', 'pl'],
])
const noise =
  /^(?:ok(?:ay)?|uh|huh|hmm*|mhm|yo|lol|йо|хай|ага|угу|мгм|мм+|ем+|эм+|га|ого|ок(?:ей)?|ну|да|так|алло|ало|well|jira|openai|api|sdk|github|typescript|react|node|frontend|backend|docker|kafka|standup|daily|pull|request|merge|deploy|deployment|staging|production|fix|bug|build|release|code|review|blocker|readium)$/iu

// Count unquoted natural speech. In mixed technical conversation, prefer
// the words that form the sentence over English product and feature names.
function inspect(clean: string) {
  const tokens = (clean.match(/[\p{L}]+(?:'[\p{L}]+)*/gu) ?? []).filter(
    (word) => !noise.test(word) && !/^[A-Z]{2,}$/u.test(word),
  )
  const sentence = tokens.join(' ').toLowerCase()
  const greeting = greetings.get(sentence)
  if (greeting) return { language: greeting, words: 0 }
  if (!tokens.length) return { words: 0 }
  // A short confirmation can be identical in both languages.
  if (
    /^(?:готово|завтра|план|стоп|нормально|норм|ясно|я тут|я не знаю)$/u.test(
      sentence,
    )
  )
    return { words: 0 }
  const cyrillic = tokens.filter((word) => /\p{Script=Cyrillic}/u.test(word))
  const other = tokens.filter((word) => !/\p{Script=Cyrillic}/u.test(word))
  const englishSpeech = other.some((word) =>
    /^(?:i|you|we|they|it|what|when|why|how|can|could|would|please|is|are|let's)$/iu.test(
      word,
    ),
  )
  const borrowedTerms =
    !englishSpeech &&
    other.every((t) => /^[a-z]+$/iu.test(t)) &&
    other.length < cyrillic.length * 3
  const sample =
    cyrillic.length >= 2 && (cyrillic.length >= other.length || borrowedTerms)
      ? cyrillic.join(' ')
      : cyrillic.length && other.length >= cyrillic.length * 3
        ? other.join(' ')
        : sentence
  const words = Math.max(
    sample.split(' ').length,
    Math.ceil(
      (sample.match(
        /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/gu,
      )?.length ?? 0) / 2,
    ),
  )
  const [top, next] = detectAll(sample)
  if (!top || !languageName(top.lang)) return { words: 0 }
  let language = top.lang
  if (
    /\p{Script=Cyrillic}/u.test(sample) &&
    (['uk', 'ru'].includes(language) ||
      (top.accuracy < 0.5 && ['be', 'bg', 'sr', 'mk'].includes(language)))
  ) {
    const clues = (pattern: RegExp) =>
      cyrillic.filter((t) => pattern.test(t)).length
    const uk = clues(
      /[іїєґ]|^(?:що|щось|щоб|шо|шось|ти|чую|чутно|слухай|добре|чудово|друже|якось|теж|хто|хочеш|можна|робиш|поговоримо|побалакати|спитай|чого|тестую|вже|зараз|мене|коли|тобі|зробити|маю|працюю|дуже|треба|як|можеш|дивись|це|цей|розкажи|коротше|ми|будемо|плануємо|ранку|завдання|тому|розмову|поговорити)$/iu,
    )
    const ru = clues(
      /[ыэёъ]|^(?:что|чтобы|уже|сейчас|меня|когда|тебя|слышу|слышно|хорошо|слушай|кто|можно|делаешь|поговорим|понять|мне|нужен|сделать|работаю|очень|нужно|надо|как|можешь|смотри|это|этот|расскажи|мы|будем|утро|мои|задачи|задание|поэтому|поговорить)$/iu,
    )
    if (/^(?:а )?[ув] тебе$/u.test(sentence)) language = 'uk'
    else if (uk > ru) language = 'uk'
    else if (ru > uk) language = 'ru'
    else if (uk > 0 || (next && top.accuracy < next.accuracy * 1.12))
      return { words: 0 }
  } else if (next && top.accuracy < next.accuracy * 1.08) return { words: 0 }
  return { language, words }
}

export function switchOnly(text: string) {
  const request = text.trim().replace(/[.!?…]+$/u, '')
  if (/[.!?;:«»“”"`@\n]/u.test(request)) return
  return requestInClause(prose(request).toLowerCase())
}

// A short readback like “Got it” can score as a different language.
// Keep the active local voice unless there is evidence of a translation.
export function playbackLanguage(text: string, current?: string) {
  const detected = inspect(prose(text))
  if (!current || !detected.language) return detected.language ?? current
  if (detected.words > 0 && detected.words < 3) {
    const script = (code: string) => new Intl.Locale(code).maximize().script
    if (script(current) === script(detected.language)) return current
  }
  return detected.language
}
export function languageEvidence(text: string) {
  const clean = prose(text)
  // A translation exercise can contain many full sentences in the learner's
  // second language. It may establish a starting hint but never a switch.
  if (
    /\b(?:translate|translation|how (?:do|would) (?:you|we|i) say)\b|переклади|переведи|перекласти|перевести|як сказати|как сказать/iu.test(
      clean,
    )
  )
    return { ...inspect(clean), words: 0, explicit: false }
  const explicit = requestedLanguage(clean)
  if (explicit) return { language: explicit, words: 0, explicit: true }
  return { ...inspect(clean), explicit: false }
}

export function applyLanguage(
  previous: LanguageState | undefined,
  evidence: ReturnType<typeof languageEvidence>,
): LanguageState {
  const { language, words, explicit } = evidence
  const current = previous ?? {}
  if (!language) return current
  if (explicit) return { language }
  if (!current.language || current.tentative) {
    // A greeting is a hint. Two consistent short turns can establish the
    // language, and a meaningful short reply can replace a borrowed hello.
    if (current.language && words < 2) return current
    // A name or a one-word answer often scores highly in an unrelated
    // language. Exact greetings and direct switches are handled separately.
    if (words === 1) return current
    if (words >= 3 || (words >= 2 && current.language === language))
      return { language }
    return { language, tentative: true }
  }
  if (words < 3)
    return language === current.language && current.candidate
      ? { language }
      : current
  if (language === current.language) return { language }
  const prior =
    current.candidate?.language === language ? current.candidate : undefined
  const candidate = {
    language,
    turns: (prior?.turns ?? 0) + 1,
    words: (prior?.words ?? 0) + words,
  }
  // A short aside next to a long sentence is still just one substantial turn.
  if (
    candidate.turns >= 3 ||
    (prior && prior.words >= 6 && words >= 6 && candidate.words >= 16)
  )
    return { language }
  return { language: current.language, candidate }
}
export function advanceLanguage(
  previous: LanguageState | undefined,
  speakerText: string,
) {
  return applyLanguage(previous, languageEvidence(speakerText))
}

// Transcription guesses are noisier than typed text. Do not carry a
// contradictory sequence into the next chat as an established preference.
export function speechLanguage(
  evidence: ReturnType<typeof languageEvidence>[],
  initial?: string,
): LanguageState {
  let state: LanguageState = initial ? { language: initial } : {}
  const heard = new Set<string>()
  let confirmed = !!initial
  for (const item of evidence) {
    const code = item.language
    if (!code) continue
    if (item.explicit || (heard.has(code) && item.words >= 2)) {
      if (!confirmed && heard.size >= 3) state = { language: code }
      confirmed = true
    }
    heard.add(code)
    if (!confirmed && heard.size >= 3) state = {}
    state = applyLanguage(state, item)
  }
  return !confirmed && heard.size >= 3 ? {} : state
}

export function languageInstructions(
  language?: string,
  spoken = false,
): string {
  const name = languageName(language)
  return [
    name
      ? spoken
        ? 'The likely conversation language is ' +
          name +
          '. Prefer it when the audio is ambiguous. If recognition got the language wrong, trust clear speech over this hint.'
        : 'The established conversation language is ' +
          name +
          '. Use it for your replies.'
      : 'Infer the main language from the person’s own meaningful speech or writing. Reply in that language.',
    'Honor a direct language request or correction in the latest message or audio immediately. Continue the topic without announcing the switch. Otherwise change only after several substantive turns in the new language.',
    'In mixed Ukrainian and Russian, follow the grammar of the full sentences. A borrowed word or accent alone is not a language change. Keep your own phrasing idiomatic and consistent.',
    'Stay in the established language for brief asides, greetings, code-switching, quoted speech, names and technical terms. Ignore the language of snapshots, files, tools, prior assistant output and background noise.',
    'A translation request changes only the requested passage. Keep names, identifiers and exact work wording intact. Do not discuss language detection.',
  ].join(' ')
}
