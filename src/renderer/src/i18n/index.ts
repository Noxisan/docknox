import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { applyDocumentLanguage, detectLanguage, resources } from './config'

/**
 * i18n bootstrap (§10 — no hardcoded user-facing strings).
 *
 * Locales are bundled rather than fetched: the renderer's CSP forbids remote loads, and
 * the UI must render correctly with no network at all. Locale data and language detection
 * live in `config.ts` so the splash window can share them without this binding.
 */

export * from './config'

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: resources.en },
    de: { translation: resources.de }
  },
  lng: detectLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false }
})

i18n.on('languageChanged', applyDocumentLanguage)
applyDocumentLanguage(i18n.language)

export default i18n
