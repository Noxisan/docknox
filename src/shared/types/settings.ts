/**
 * User preferences (§8 — nothing here is ever a secret).
 *
 * Deliberately small. These are choices about how the app looks and behaves, not about
 * which engine it talks to: connection details carry credentials and belong in an
 * encrypted store, never in this file.
 */

/** `system` follows the desktop; the other two override it. */
export type ThemePreference = 'system' | 'light' | 'dark'

export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark']

/** `system` follows the desktop locale; the others pin one of the bundled languages. */
export type LanguagePreference = 'system' | 'en' | 'de'

export const LANGUAGE_PREFERENCES: readonly LanguagePreference[] = ['system', 'en', 'de']

/**
 * How each language names itself.
 *
 * Never translated: someone who cannot read the current interface language needs to find
 * their own in the list, and "German" is no help to a reader looking for "Deutsch".
 */
export const LANGUAGE_NAMES: Record<Exclude<LanguagePreference, 'system'>, string> = {
  en: 'English',
  de: 'Deutsch'
}

export interface AppSettings {
  readonly theme: ThemePreference
  readonly language: LanguagePreference
}

export const DEFAULT_SETTINGS: AppSettings = {
  // Following the desktop is the only default that is right for everyone.
  theme: 'system',
  language: 'system'
}
