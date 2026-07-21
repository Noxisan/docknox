import { X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useContainerPanelStore, type PanelView } from '@renderer/store/container-panel'
import { PanelTabs } from './PanelTabs'

/**
 * The header every container panel shares (§4, §9).
 *
 * One definition so the four views cannot drift into four slightly different headers, and
 * so the rule about which views a container can actually offer lives in one place.
 */
export function PanelHeader({
  title,
  subtitle,
  view,
  running,
  onClose,
  actions,
  autoFocusClose = true
}: {
  title: string
  subtitle: string
  view: PanelView
  /** Decides whether a terminal is offered at all — a stopped container has no shell. */
  running: boolean
  onClose: () => void
  /** View-specific controls, shown before the tabs. */
  actions?: ReactNode
  /**
   * The terminal takes focus itself on open, so it opts out rather than having focus
   * yanked to the close button the moment a shell appears.
   */
  autoFocusClose?: boolean
}): ReactNode {
  const { t } = useTranslation()
  const setView = useContainerPanelStore((s) => s.setView)
  const closeButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (autoFocusClose) closeButton.current?.focus()
  }, [autoFocusClose])

  return (
    <header className="flex items-center justify-between gap-3 border-b border-border-subtle px-4 py-3">
      <div className="min-w-0">
        <h2 className="dk-mono truncate text-[13px] text-text-primary">{title}</h2>
        <p className="truncate text-[11px] text-text-muted">{subtitle}</p>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {actions}
        <PanelTabs view={view} running={running} onChange={setView} />
        <button
          ref={closeButton}
          type="button"
          onClick={onClose}
          title={t('panel.close')}
          aria-label={t('panel.close')}
          className="rounded p-1.5 text-text-muted transition-colors hover:bg-surface-overlay hover:text-text-primary"
        >
          <X size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
        </button>
      </div>
    </header>
  )
}
