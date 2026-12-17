// A caller can veto storage without restating a task, or allow a private
// memory while forbidding disclosure. Normalize only the policy check.
function words(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’ʼ'\p{Cf}]/gu, '')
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

// A disclosure veto can refer to a destination ("not for standup") or
// to an action ("don't pass this on"). It needn't use the word "share".
// Check the entire message before splitting it into facts.
function vetoesSharing(value: string) {
  return (
    /\b(?:private|secret|confidential|between (?:us|you and me)|keep (?:it|this|that) to yourself|just for me|for your ears only|not for (?:the )?(?:team|sharing|stand ?up|daily)|no sharing|leave (?:it|this|that) out|keep (?:it|this|that) (?:out|quiet)|off limits)\b|тільки (?:для мене|між нами)|особисте|приватн|конфіденц|між нами|між тобою і мною|между нами|конфиденц|только для меня|не для (?:команд|дейл|стендап)/u.test(
      value,
    ) ||
    /\b(?:(?:withdraw|revoke|unshare) (?:(?:my|that|this|the|last|previous|all) ){0,3}(?:it|updates?|permission|consent|sharing|access)|stop sharing|stop sending)\b|відклич|скасуй пошир|припини (?:ділитися|пошир)|отзови|перестань делиться/u.test(
      value,
    ) ||
    declined(
      value,
      /^(?:shar(?:e[ds]?|ing)|tell|told|send|sent|ask|contact|message|notify|mention(?:ed)?|disclose[ds]?|forward(?:ed)?|report(?:ed)?|publish(?:ed)?|reveal(?:ed)?|pass(?:ed)?|bring up|bring (?:it|that|this) up|include[ds]?|repeat(?:ed)?|post(?:ed)?|announce[ds]?|say|discuss(?:ed)?)\b/u,
      /^(?:питай|запитуй|пиши|писати|надсила|відправ|спрашива|отправ|діли|розпові|розказ|кажи|казати|пошир|передава|розкри|повідом|згад|говор|винос|озвуч|оголош|включа|додава|обговор|публіку|афіш|рассказ|раскры|дели|сообща|упомина|упомян|передай|поделись|скажи)/u,
    ) ||
    // Passive and indirect requests may put the subject between the
    // negative and the verb, including mixed-language workplace speech.
    /(?:^| )(?:no|not|dont|never|shouldnt|mustnt|avoid|without|не|нікому|никому) (?:[\p{L}\p{N}]+ ){0,8}(?:shar(?:ed?|ing)|pass(?:ed)? on|mention|disclos|report|tell|told|stand ?up|дейл|стендап|згад|розголош|розкри|розпові|повідом|переда|пошир|казати|упом|делит|рассказ)/u.test(
      value,
    )
  )
}

export function restricted(text: string) {
  const value = words(text)
  return skipsStorage(value) || vetoesSharing(value)
}

// A standalone follow-up can retract an earlier grant. A veto accompanying
// a fresh update suppresses only that update, leaving unrelated notes alone.
export function withdrawalScope(
  text: string,
  duringCall = false,
): 'last' | 'all' | undefined {
  const request = text.trim().replace(/[.!?…]+$/u, '')
  if (/["“”«».!?…]/u.test(request)) return
  const value = words(request).replace(
    /^(?:(?:please|actually|wait|будь ласка|стоп|пожалуйста) )+/u,
    '',
  )
  if (!vetoesSharing(value)) return
  if (
    !/^(?:dont|do not|never|i dont want|i do not want|keep|leave|withdraw|revoke|unshare|stop sharing|just between|не |нікому|никому|я не хочу|відклич|отзови|скасуй|припини|залиш|оставь|тільки між|только между)/u.test(
      value,
    ) ||
    /\b(?:i am|im|i have|i accepted|task is|work is|cursor is|format is)\b|у мене|я заблокован|я застряг/u.test(
      value,
    )
  )
    return
  if (
    /\b(?:all (?:my |the )?updates|everything|any updates)\b|^stop sharing$|(?:усі|всі|все) (?:мої |мои )?(?:оновлен|обновлен|звіти)/u.test(
      value,
    )
  )
    return 'all'
  // In a call, "that" ordinarily refers to what the caller just said.
  // Only an explicit reference to an earlier grant can retract prior work.
  if (
    /\b(?:last|previous|latest|earlier|withdraw|unshare|revoke)\b|останн|попередн|предыдущ|последн|відклич|отзови/u.test(
      value,
    )
  )
    return 'last'
  if (
    !duringCall &&
    /\b(?:it|this|that|anyone|between us)\b|(?:^| )(?:це|про це|цього|нікому|это|этом|никому|між нами|между нами)(?: |$)/u.test(
      value,
    )
  )
    return 'last'
}

// A restriction on the original turn also applies to a condensed model note.
export function projectOnly(text: string) {
  const value = words(text)
  return (
    restricted(text) ||
    /\b(?:only (?:in |within |for )?(?:this |the )?(?:project|workspace|here)|(?:this|the) (?:project|workspace) only|(?:stay|keep (?:it|this|that)) (?:(?:in|within) this (?:project|workspace)|here|local))\b/u.test(
      value,
    ) ||
    /(?:тільки|лише) (?:тут|[ву] цьому|для цього|в межах)|только (?:здесь|в этом|для этого)|(?:залиш|оставь) (?:це |это )?(?:тут|здесь|[ву] цьому|в этом)/u.test(
      value,
    ) ||
    // A restriction can name the excluded destination instead of this one.
    (/(?:^| )(?:dont|not|never|no|avoid|without|не|ніколи|никогда)(?: |$)/u.test(
      value,
    ) &&
      /\b(?:elsewhere|outside|across|another|other|different|anywhere)\b|інш|других|другом|іншому|поза межами/u.test(
        value,
      ))
  )
}
