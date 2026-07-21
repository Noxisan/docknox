import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { DockerError } from '@shared/types/docker-error'
import type { StreamSubscription } from '@shared/ipc-channels'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { useContainerPanelStore } from '@renderer/store/container-panel'
import { PanelTabs } from './PanelTabs'
import '@xterm/xterm/css/xterm.css'

/**
 * An interactive shell inside a running container (§1).
 *
 * The terminal is a real emulator rather than a text box: a shell needs escape sequences,
 * a cursor and a controlling TTY, and anything less turns `top` or an editor into garbage.
 * xterm.js owns the DOM inside this panel, so React renders the frame and then keeps out
 * of the way — re-rendering a terminal on every keystroke would fight it for control.
 *
 * The session ends when the shell exits or the panel closes; there is no reconnect,
 * because a shell that silently comes back is not the same shell.
 */

/** `sh` exists in every image worth execing into; `bash` is the nicer one when present. */
const SHELLS = ['/bin/sh', '/bin/bash', '/bin/ash'] as const

export function ExecPanel({
  containerId,
  containerName,
  onClose
}: {
  containerId: string
  containerName: string
  onClose: () => void
}): ReactNode {
  const { t } = useTranslation()
  const describeError = useDockerErrorMessage()
  const setView = useContainerPanelStore((s) => s.setView)

  const host = useRef<HTMLDivElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const [shell, setShell] = useState<string>(SHELLS[0])
  const [error, setError] = useState<DockerError | undefined>(undefined)
  const [exitCode, setExitCode] = useState<number | undefined>(undefined)
  const [running, setRunning] = useState(false)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      // Escape belongs to the shell while it has focus — vim would be unusable otherwise.
      if (event.key === 'Escape' && document.activeElement === closeButton.current) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose])

  useEffect(() => {
    const element = host.current
    if (element === null) return undefined

    const terminal = new Terminal({
      convertEol: true,
      cursorBlink: true,
      fontSize: 12,
      fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--font-mono'),
      theme: {
        // Read from the theme tokens so the terminal follows light and dark with everything
        // else, rather than being the one black rectangle in a light interface.
        background: getComputedStyle(document.documentElement)
          .getPropertyValue('--surface-base')
          .trim(),
        foreground: getComputedStyle(document.documentElement)
          .getPropertyValue('--text-primary')
          .trim()
      }
    })

    const fit = new FitAddon()
    terminal.loadAddon(fit)
    terminal.open(element)
    fit.fit()
    terminal.focus()

    let subscription: StreamSubscription | undefined
    let disposed = false
    setRunning(true)
    setExitCode(undefined)
    setError(undefined)

    void window.docknox.streams
      .subscribe(
        { kind: 'exec', containerId, command: [shell], cols: terminal.cols, rows: terminal.rows },
        (frame) => {
          if (frame.type === 'exec-output') terminal.write(frame.data)
          else if (frame.type === 'exec-exit') {
            setExitCode(frame.exitCode)
            setRunning(false)
          } else if (frame.type === 'error') {
            setError(frame.error)
            setRunning(false)
          } else if (frame.type === 'closed') setRunning(false)
        }
      )
      .then((result) => {
        if (!result.ok) {
          setError(result.error)
          setRunning(false)
          return
        }
        if (disposed) {
          result.value.dispose()
          return
        }
        subscription = result.value
        terminal.onData((data) => {
          subscription?.send({ type: 'input', data })
        })
      })

    const resize = new ResizeObserver(() => {
      fit.fit()
      subscription?.send({ type: 'resize', cols: terminal.cols, rows: terminal.rows })
    })
    resize.observe(element)

    return () => {
      disposed = true
      resize.disconnect()
      subscription?.dispose()
      terminal.dispose()
    }
  }, [containerId, shell])

  return (
    <aside
      aria-label={t('panel.execFor', { name: containerName })}
      className="flex w-[38rem] max-w-full shrink-0 flex-col border-s border-border-subtle bg-surface-raised"
    >
      <header className="flex items-center justify-between gap-3 border-b border-border-subtle px-4 py-3">
        <div className="min-w-0">
          <h2 className="dk-mono truncate text-[13px] text-text-primary">{containerName}</h2>
          <p className="text-[11px] text-text-muted">
            {running
              ? t('panel.execRunning', { shell })
              : exitCode === undefined
                ? t('panel.exec')
                : t('panel.execExited', { code: exitCode })}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <label className="sr-only" htmlFor="exec-shell">
            {t('panel.execShell')}
          </label>
          <select
            id="exec-shell"
            value={shell}
            onChange={(e) => {
              setShell(e.target.value)
            }}
            className="dk-mono rounded border border-border-subtle bg-surface-base px-1.5 py-0.5 text-[11px] text-text-primary focus:border-accent"
          >
            {SHELLS.map((candidate) => (
              <option key={candidate} value={candidate}>
                {candidate}
              </option>
            ))}
          </select>
          <PanelTabs view="exec" onChange={setView} />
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

      {error !== undefined ? (
        <div
          role="alert"
          className="flex items-start gap-2 border-b border-border-subtle px-4 py-2"
        >
          <TriangleAlert
            size={14}
            strokeWidth={ICON_STROKE}
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-status-error"
          />
          <p className="text-text-primary">
            {describeError(error)} {t('panel.execShellHint')}
          </p>
        </div>
      ) : null}

      {/* xterm owns everything inside this element. */}
      <div ref={host} className="min-h-0 flex-1 bg-surface-base p-2" />
    </aside>
  )
}
