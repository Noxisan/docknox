import { Minus, Square, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ICON_STROKE } from './resource-icons'

/**
 * The window's own title bar (§9).
 *
 * Drawn rather than delegated to the desktop, so the top of the window belongs to the same
 * palette as everything under it instead of being a grey strip bolted on. It carries the
 * wordmark, the drag region, and the three controls a window needs.
 *
 * The whole bar drags; only the buttons opt out. Without that, a frameless window becomes
 * one a user cannot move.
 */

/** Close is the only control that turns red — the one action with consequences. */
function WindowButton({
  icon: Icon,
  label,
  onClick,
  danger = false
}: {
  icon: typeof Minus
  label: string
  onClick: () => void
  danger?: boolean
}): ReactNode {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      // Excluded from the drag region, or the button would only ever move the window.
      style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      className={`inline-flex h-full w-11 items-center justify-center text-text-muted transition-colors ${
        danger
          ? 'hover:bg-status-error hover:text-white'
          : 'hover:bg-surface-overlay hover:text-text-primary'
      }`}
    >
      <Icon size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
    </button>
  )
}

export function TitleBar(): ReactNode {
  const { t } = useTranslation()
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    void window.docknox.window.state().then((state) => {
      setMaximized(state.maximized)
    })
    // The desktop can maximise the window too — a tiling shortcut, a double-click — so the
    // glyph follows the window rather than only the button that was pressed.
    return window.docknox.window.onStateChanged((state) => {
      setMaximized(state.maximized)
    })
  }, [])

  return (
    <header
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      className="flex h-9 shrink-0 items-center justify-between border-b border-border-subtle bg-surface-raised ps-4"
    >
      <span className="select-none text-[12px] font-medium tracking-wide text-text-primary">
        DockNox
      </span>

      <div className="flex h-full items-stretch">
        <WindowButton
          icon={Minus}
          label={t('window.minimize')}
          onClick={() => void window.docknox.window.minimize()}
        />
        <WindowButton
          icon={Square}
          label={maximized ? t('window.restore') : t('window.maximize')}
          onClick={() => void window.docknox.window.toggleMaximize()}
        />
        <WindowButton
          danger
          icon={X}
          label={t('window.close')}
          onClick={() => void window.docknox.window.close()}
        />
      </div>
    </header>
  )
}
