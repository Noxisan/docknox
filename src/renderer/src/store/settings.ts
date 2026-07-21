import { create } from 'zustand'
import { DEFAULT_SETTINGS, type AppSettings, type ThemePreference } from '@shared/types/settings'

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

interface SettingsStore {
  readonly settings: AppSettings
  readonly ready: boolean
  load: () => Promise<void>
  setTheme: (theme: ThemePreference) => Promise<void>
}

export const useSettingsStore = create<SettingsStore>((set) => ({
  settings: DEFAULT_SETTINGS,
  ready: false,

  load: async () => {
    const settings = await window.docknox.settings.get()
    applyTheme(settings.theme)
    set({ settings, ready: true })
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
