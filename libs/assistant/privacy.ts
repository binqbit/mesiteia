// A caller can veto storage without restating a task, or allow a private
// memory while forbidding disclosure. Normalize only the policy check.
function words(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’ʼ']/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

// Keep the gap bounded and grammatical. “I don't want to wait. Save this”
// must not be treated as a request to forget the next sentence.
const negativeEn =
  /\b(?:do not|dont|never|rather not) (?:(?:ever|please|want|you|anyone|to|this|that|it|anything|my|the|information|details|be) ){0,7}/gu
const negativeUkRu =
  /(?:^| )не (?:(?:треба|потрібно|хочу|можна|надо|нужно|щоб|чтобы|ти|ви|ты|вы|нікому|никому|про|об|це|цю|нічого|все|розмову|это|этом|ничего|этот|разговор) ){0,7}/gu

function declined(text: string, en: RegExp, ukRu: RegExp) {
  for (const [prefix, action] of [
    [negativeEn, en],
    [negativeUkRu, ukRu],
  ]) {
    for (const match of text.matchAll(prefix)) {
      if (action.test(text.slice(match.index + match[0].length))) return true
    }
  }
  return false
}

function skipsStorage(text: string) {
  return (
    /\b(?:off the record|no (?:notes|recording|summary|memory))\b|без запис[уи]|не роби (?:заміток|нотаток|підсумку)/u.test(
      text,
    ) ||
    declined(
      text,
      /^(?:save[ds]?|remember(?:ed)?|record(?:ed)?|store[ds]?|keep|kept|take notes|summari[sz]e[ds]?)\b/u,
      /^(?:запамят|зберіг|запис|сохран|запомин)/u,
    )
  )
}

export function declinesStorage(text: string) {
  return skipsStorage(words(text))
}

export function restricted(text: string) {
  const value = words(text)
  return (
    skipsStorage(value) ||
    /\b(?:private|secret|confidential|between us|keep (?:it|this) to yourself|just for me|not for (?:the )?(?:team|sharing|standup)|no sharing)\b|тільки (?:для мене|між нами)|особисте|приватн|конфіденц|між нами|между нами|конфиденц|только для меня/u.test(
      value,
    ) ||
    declined(
      value,
      /^(?:share[ds]?|tell|told|send|sent|ask|contact|message|notify|mention(?:ed)?|disclose[ds]?|forward(?:ed)?|report(?:ed)?|publish(?:ed)?|reveal(?:ed)?)\b/u,
      /^(?:питай|запитуй|пиши|писати|надсила|відправ|спрашива|отправ|діли|розпові|розказ|кажи|казати|пошир|передава|розкри|повідом|рассказ|говори|раскры|дели|сообща)/u,
    )
  )
}
