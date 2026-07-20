import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './locales/en.json'
import de from './locales/de.json'

/**
 * i18n bootstrap (§10 — no hardcoded user-facing strings).
 *
 * Locales are bundled rather than fetched: the renderer's CSP forbids remote loads, and
 * the UI must render correctly with no network at all.
 */

export const SUPPORTED_LANGUAGES = ['en', 'de'] as const
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number]

/** Languages docknox renders right-to-left. Kept here so layout can stay mirror-safe (§9). */
const RTL_LANGUAGES: ReadonlySet<string> = new Set(['ar', 'he', 'fa', 'ur'])

function detectLanguage(): SupportedLanguage {
  const candidates = [...navigator.languages, navigator.language]
  for (const candidate of candidates) {
    const base = candidate.split('-')[0]
    if (base !== undefined && (SUPPORTED_LANGUAGES as readonly string[]).includes(base)) {
      return base as SupportedLanguage
    }
  }
  return 'en'
}

export function applyDocumentLanguage(language: string): void {
  document.documentElement.lang = language
  document.documentElement.dir = RTL_LANGUAGES.has(language.split('-')[0] ?? '') ? 'rtl' : 'ltr'
}

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    de: { translation: de }
  },
  lng: detectLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false }
})

i18n.on('languageChanged', applyDocumentLanguage)
applyDocumentLanguage(i18n.language)

export default i18n
