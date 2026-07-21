import en from './locales/en.json'
import de from './locales/de.json'

/**
 * Locale data and language detection, free of any framework binding.
 *
 * Split out from the i18next bootstrap so the splash window can read the same strings
 * without pulling i18next and the React binding into the one bundle that has to paint in
 * the first frame (§9).
 */

export const SUPPORTED_LANGUAGES = ['en', 'de'] as const
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number]

export const resources = { en, de } as const

/** Languages docknox renders right-to-left. Kept here so layout can stay mirror-safe (§9). */
const RTL_LANGUAGES: ReadonlySet<string> = new Set(['ar', 'he', 'fa', 'ur'])

export function detectLanguage(): SupportedLanguage {
  const candidates = [...navigator.languages, navigator.language]
  for (const candidate of candidates) {
    const base = candidate.split('-')[0]
    if (base !== undefined && (SUPPORTED_LANGUAGES as readonly string[]).includes(base)) {
      return base as SupportedLanguage
    }
  }
  return 'en'
}

/**
 * Turns a stored preference into the language to actually render.
 *
 * `system` re-runs detection rather than remembering what was detected once, so moving the
 * desktop to another locale is picked up on the next start without touching settings.
 */
export function resolveLanguage(preference: string): SupportedLanguage {
  return preference === 'en' || preference === 'de' ? preference : detectLanguage()
}

export function applyDocumentLanguage(language: string): void {
  document.documentElement.lang = language
  document.documentElement.dir = RTL_LANGUAGES.has(language.split('-')[0] ?? '') ? 'rtl' : 'ltr'
}
