import { Languages } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { LANGUAGE_NAMES, LANGUAGE_PREFERENCES } from '@shared/types/settings'
import { ICON_STROKE } from '@renderer/components/resource-icons'
import { useRovingFocus } from '@renderer/hooks/useRovingFocus'
import { useSettingsStore } from '@renderer/store/settings'

/**
 * Language choice (§9, §10).
 *
 * Each language is labelled with its own name rather than a translated one: someone who
 * cannot read the current interface needs to spot theirs in the list, and "German" is no
 * help to a reader looking for "Deutsch". Only "System" is translated, because whoever
 * reads it can already read the interface.
 */
export function LanguageControl(): ReactNode {
  const { t } = useTranslation()
  const language = useSettingsStore((s) => s.settings.language)
  const setLanguage = useSettingsStore((s) => s.setLanguage)
  const { itemProps } = useRovingFocus(
    LANGUAGE_PREFERENCES,
    language,
    (value) => {
      void setLanguage(value)
    },
    { activateOnFocus: true }
  )

  return (
    <div
      role="radiogroup"
      aria-label={t('settings.language.label')}
      className="inline-flex items-center gap-0.5 rounded-lg border border-border-subtle p-0.5"
    >
      {LANGUAGE_PREFERENCES.map((preference, index) => {
        const selected = language === preference

        return (
          <button
            key={preference}
            type="button"
            role="radio"
            {...itemProps(index)}
            aria-checked={selected}
            // The label is not in the interface language, so state the language it selects.
            aria-label={
              preference === 'system' ? t('settings.language.system') : LANGUAGE_NAMES[preference]
            }
            onClick={() => {
              void setLanguage(preference)
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors ${
              selected
                ? 'bg-surface-overlay text-text-primary'
                : 'text-text-muted hover:text-text-primary'
            }`}
          >
            {preference === 'system' ? (
              <>
                <Languages size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                {t('settings.language.system')}
              </>
            ) : (
              LANGUAGE_NAMES[preference]
            )}
          </button>
        )
      })}
    </div>
  )
}
