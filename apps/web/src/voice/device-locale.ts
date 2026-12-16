export interface LocalPacks {
  available(options: { langs: string[]; processLocally: true }): Promise<string>
}

function parse(tag: string) {
  try {
    return new Intl.Locale(tag.replaceAll('_', '-'))
  } catch {
    // Installed voices sometimes report an empty or invalid locale.
    return undefined
  }
}

function candidates(preferred?: string) {
  const browser = [navigator.language, ...navigator.languages]
    .map(parse)
    .filter((locale) => locale !== undefined)
  const languages = new Set([
    preferred,
    ...browser.map((locale) => locale.language),
  ])
  const tags = new Set<string>()
  for (const language of languages) {
    if (!language) continue
    for (const locale of browser) {
      if (locale.language === language) tags.add(locale.baseName)
    }
    // A switch can name a language outside the browser's preferences.
    const region = parse(language)?.maximize().region
    if (region) tags.add(language + '-' + region)
    tags.add(language)
  }
  return [...tags]
}

// Probe one candidate at a time. A browser may reject unsupported locales
// even when another preferred language is already installed.
export async function installedLocale(
  engine: LocalPacks,
  preferred?: string,
  active?: string,
) {
  if (active && parse(active)?.language === preferred) return active
  for (const tag of candidates(preferred)) {
    // During a conversation keep the working pack until another is ready.
    if (active && parse(tag)?.language !== preferred) continue
    try {
      const status = await engine.available({
        langs: [tag],
        processLocally: true,
      })
      if (status === 'available') return tag
    } catch {
      continue
    }
  }
}

export function localVoice(
  voices: SpeechSynthesisVoice[],
  language: string,
  input: string,
) {
  const matching = voices.filter(
    (v) => v.localService && parse(v.lang)?.language === language,
  )
  return matching.find((v) => parse(v.lang)?.baseName === input) ?? matching[0]
}

export function languageName(tag: string) {
  const language = parse(tag)?.language
  return (
    language && new Intl.DisplayNames('en', { type: 'language' }).of(language)
  )
}
