import { Monitor, Moon, Sun } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { THEME_PREFERENCES, type ThemePreference } from '@shared/types/settings'
import { ICON_STROKE } from '@renderer/components/resource-icons'
import { useRovingFocus } from '@renderer/hooks/useRovingFocus'
import { useSettingsStore } from '@renderer/store/settings'

const ICONS: Record<ThemePreference, LucideIcon> = {
  system: Monitor,
  light: Sun,
  dark: Moon
}

/**
 * Theme choice (§9).
 *
 * Three explicit options rather than a two-state toggle: "follow the desktop" is a real
 * preference, and a toggle cannot express it — it would silently pin whatever the user
 * happened to be looking at when they first pressed it.
 */
export function ThemeControl(): ReactNode {
  const { t } = useTranslation()
  const theme = useSettingsStore((s) => s.settings.theme)
  const setTheme = useSettingsStore((s) => s.setTheme)
  const { itemProps } = useRovingFocus(
    THEME_PREFERENCES,
    theme,
    (value) => {
      void setTheme(value)
    },
    { activateOnFocus: true }
  )

  return (
    <div
      role="radiogroup"
      aria-label={t('settings.theme.label')}
      className="inline-flex items-center gap-0.5 rounded-lg border border-border-subtle p-0.5"
    >
      {THEME_PREFERENCES.map((preference, index) => {
        const Icon = ICONS[preference]
        const selected = theme === preference

        return (
          <button
            key={preference}
            type="button"
            role="radio"
            {...itemProps(index)}
            aria-checked={selected}
            onClick={() => {
              void setTheme(preference)
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors ${
              selected
                ? 'bg-surface-overlay text-text-primary'
                : 'text-text-muted hover:text-text-primary'
            }`}
          >
            <Icon size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
            {t(`settings.theme.${preference}`)}
          </button>
        )
      })}
    </div>
  )
}
