import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { PanelView } from '@renderer/store/container-panel'

/** The details/logs switch shared by both panel views, so the header never jumps. */
export function PanelTabs({
  view,
  onChange
}: {
  view: PanelView
  onChange: (view: PanelView) => void
}): ReactNode {
  const { t } = useTranslation()

  return (
    <div
      role="tablist"
      aria-label={t('panel.views')}
      className="flex items-center gap-0.5 rounded-md border border-border-subtle p-0.5"
    >
      {(['details', 'stats', 'logs', 'exec'] as const).map((value) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={view === value}
          onClick={() => {
            onChange(value)
          }}
          className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
            view === value
              ? 'bg-surface-overlay text-text-primary'
              : 'text-text-muted hover:text-text-primary'
          }`}
        >
          {t(`panel.${value}`)}
        </button>
      ))}
    </div>
  )
}
