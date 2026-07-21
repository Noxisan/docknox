import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useRovingFocus } from '@renderer/hooks/useRovingFocus'
import type { PanelView } from '@renderer/store/container-panel'

/** The id of the region these tabs switch, so each tab can point at what it controls. */
export const PANEL_BODY_ID = 'container-panel-body'

const VIEWS: readonly PanelView[] = ['details', 'stats', 'logs', 'exec']

/**
 * The view switch shared by every container panel.
 *
 * A stopped container has no shell to attach to, so the terminal is offered as unavailable
 * rather than as a button that reports the engine's refusal after the fact — the same rule
 * that keeps built-in networks out of a removal plan. Details and logs stay available,
 * because the engine still holds both for a container that has stopped.
 */
export function PanelTabs({
  view,
  running,
  onChange
}: {
  view: PanelView
  running: boolean
  onChange: (view: PanelView) => void
}): ReactNode {
  const { t } = useTranslation()
  const { itemProps } = useRovingFocus(VIEWS, view, onChange)

  return (
    <div
      role="tablist"
      aria-label={t('panel.views')}
      className="flex items-center gap-0.5 rounded-md border border-border-subtle p-0.5"
    >
      {VIEWS.map((value, index) => {
        const selected = view === value
        // A session that died while open stays reachable, so its last output and exit code
        // remain readable rather than vanishing the moment the container stops.
        const unavailable = value === 'exec' && !running && !selected

        return (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={PANEL_BODY_ID}
            disabled={unavailable}
            {...itemProps(index)}
            title={unavailable ? t('panel.execUnavailable') : undefined}
            onClick={() => {
              onChange(value)
            }}
            className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
              selected
                ? 'bg-surface-overlay text-text-primary'
                : 'text-text-muted hover:text-text-primary'
            } disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-text-muted`}
          >
            {t(`panel.${value}`)}
          </button>
        )
      })}
    </div>
  )
}
