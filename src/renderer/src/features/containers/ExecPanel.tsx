import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { DockerError } from '@shared/types/docker-error'
import type { StreamSubscription } from '@shared/ipc-channels'
import { ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { PanelHeader } from './PanelHeader'
import { PANEL_BODY_ID } from './PanelTabs'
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

/**
 * What "Auto" tries, in order: the nicest shell first, then the ones that are always there.
 * bash on Debian-ish images, sh everywhere, ash on Alpine.
 */
const AUTO_SHELLS = ['/bin/bash', '/bin/sh', '/bin/ash'] as const

/** Explicit choices, for when a specific shell is wanted rather than the best available. */
const SHELL_CHOICES = ['auto', ...AUTO_SHELLS] as const

type ShellChoice = (typeof SHELL_CHOICES)[number]

export function ExecPanel({
  containerId,
  containerName,
  running: containerRunning,
  onClose
}: {
  containerId: string
  containerName: string
  running: boolean
  onClose: () => void
}): ReactNode {
  const { t } = useTranslation()
  const describeError = useDockerErrorMessage()

  const host = useRef<HTMLDivElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const [choice, setChoice] = useState<ShellChoice>('auto')
  // Which shell the engine actually accepted, reported once the session opens.
  const [shell, setShell] = useState<string | undefined>(undefined)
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
    setShell(undefined)

    void window.docknox.streams
      .subscribe(
        {
          kind: 'exec',
          containerId,
          shells: choice === 'auto' ? [...AUTO_SHELLS] : [choice],
          cols: terminal.cols,
          rows: terminal.rows
        },
        (frame) => {
          if (frame.type === 'exec-ready') setShell(frame.shell)
          else if (frame.type === 'exec-output') terminal.write(frame.data)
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
  }, [containerId, choice])

  return (
    <aside
      aria-label={t('panel.execFor', { name: containerName })}
      className="flex w-[38rem] max-w-full shrink-0 flex-col border-s border-border-subtle bg-surface-raised"
    >
      <PanelHeader
        title={containerName}
        subtitle={
          running && shell !== undefined
            ? t('panel.execRunning', { shell })
            : running
              ? t('panel.execConnecting')
              : exitCode === undefined
                ? t('panel.exec')
                : t('panel.execExited', { code: exitCode })
        }
        view="exec"
        running={containerRunning}
        onClose={onClose}
        autoFocusClose={false}
        actions={
          <>
            <label className="sr-only" htmlFor="exec-shell">
              {t('panel.execShell')}
            </label>
            <select
              id="exec-shell"
              value={choice}
              onChange={(e) => {
                setChoice(e.target.value as ShellChoice)
              }}
              className="dk-mono rounded border border-border-subtle bg-surface-base px-1.5 py-0.5 text-[11px] text-text-primary focus:border-accent"
            >
              {SHELL_CHOICES.map((candidate) => (
                <option key={candidate} value={candidate}>
                  {candidate === 'auto' ? t('panel.execAuto') : candidate}
                </option>
              ))}
            </select>
          </>
        }
      />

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
            {describeError(error)}{' '}
            {choice === 'auto' ? t('panel.execNoShell') : t('panel.execShellHint')}
          </p>
        </div>
      ) : null}

      {/* xterm owns everything inside this element. */}
      <div
        ref={host}
        id={PANEL_BODY_ID}
        role="tabpanel"
        tabIndex={-1}
        className="min-h-0 flex-1 bg-surface-base p-2"
      />
    </aside>
  )
}
