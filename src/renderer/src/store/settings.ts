import { create } from 'zustand'
import i18n from '@renderer/i18n'
import { applyDocumentLanguage, resolveLanguage } from '@renderer/i18n/config'
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type LanguagePreference,
  type ThemePreference
} from '@shared/types/settings'

/**
 * User preferences mirrored from the main process (§6 — one source of truth).
 *
 * The theme is applied to the document rather than held in React state, because the CSS
 * tokens key off `data-theme` and every surface in the app reads them.
 */

/**
 * Removing the attribute is what lets the stylesheet's `prefers-color-scheme` query take
 * over — that is what "system" means, and it is why the document must not carry a
 * hardcoded theme.
 */
export function applyTheme(theme: ThemePreference): void {
  const root = document.documentElement
  if (theme === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', theme)
}

/** Switching language also switches the document's `lang` and direction (§9, RTL-safe). */
export function applyLanguage(preference: LanguagePreference): void {
  const language = resolveLanguage(preference)
  void i18n.changeLanguage(language)
  applyDocumentLanguage(language)
}

interface SettingsStore {
  readonly settings: AppSettings
  readonly ready: boolean
  load: () => Promise<void>
  setTheme: (theme: ThemePreference) => Promise<void>
  setLanguage: (language: LanguagePreference) => Promise<void>
}

export const useSettingsStore = create<SettingsStore>((set) => ({
  settings: DEFAULT_SETTINGS,
  ready: false,

  load: async () => {
    const settings = await window.docknox.settings.get()
    applyTheme(settings.theme)
    applyLanguage(settings.language)
    set({ settings, ready: true })
  },

  setLanguage: async (language) => {
    applyLanguage(language)
    const settings = await window.docknox.settings.update({ language })
    applyLanguage(settings.language)
    set({ settings })
  },

  setTheme: async (theme) => {
    // Applied before the round trip so the choice feels immediate; main returns the stored
    // result, which is what the store then holds.
    applyTheme(theme)
    const settings = await window.docknox.settings.update({ theme })
    applyTheme(settings.theme)
    set({ settings })
  }
}))
