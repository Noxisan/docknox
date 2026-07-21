import { ArrowDownToLine, Eraser, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode, type UIEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { LogLine } from '@shared/types/stream'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { useContainerPanelStore } from '@renderer/store/container-panel'
import { PanelTabs } from './PanelTabs'
import { LOG_BUFFER_LIMIT, useContainerLogs } from './useContainerLogs'

/** How close to the bottom still counts as "following" after a manual scroll. */
const FOLLOW_THRESHOLD_PX = 24

function formatTimestamp(timestampMs: number | undefined, locale: string): string {
  if (timestampMs === undefined) return ''
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(timestampMs)
}

function LogRow({
  line,
  locale,
  stderrLabel
}: {
  line: LogLine
  locale: string
  stderrLabel: string
}): ReactNode {
  const isStderr = line.channel === 'stderr'

  return (
    <div
      className={`flex gap-3 border-s-2 px-3 py-px ${
        isStderr ? 'border-s-status-error bg-status-error/5' : 'border-s-transparent'
      }`}
    >
      {line.timestampMs !== undefined ? (
        <time
          dateTime={new Date(line.timestampMs).toISOString()}
          className="shrink-0 select-none text-text-muted"
        >
          {formatTimestamp(line.timestampMs, locale)}
        </time>
      ) : null}
      <span className="min-w-0 whitespace-pre-wrap break-all text-text-primary">
        {/* The channel is conveyed by the marker as well as colour (§9), and named for
            assistive tech since a border alone says nothing. */}
        {isStderr ? <span className="sr-only">{stderrLabel} </span> : null}
        {line.text}
      </span>
    </div>
  )
}

/**
 * The log surface for one container (§9: a detail panel for the selected resource).
 *
 * Output never animates and never re-flows: new lines append, and the view only scrolls
 * itself while the operator is actually at the bottom. Scrolling up to read something
 * pins the view there instead of yanking it back down on the next line.
 */
export function LogPanel({
  containerId,
  containerName,
  onClose
}: {
  containerId: string
  containerName: string
  onClose: () => void
}): ReactNode {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const describeError = useDockerErrorMessage()
  const { lines, status, error, truncated, clear } = useContainerLogs(containerId)
  const setView = useContainerPanelStore((s) => s.setView)

  const [following, setFollowing] = useState(true)
  const viewport = useRef<HTMLDivElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    closeButton.current?.focus()
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose])

  useEffect(() => {
    if (!following) return
    const element = viewport.current
    if (element !== null) element.scrollTop = element.scrollHeight
  }, [lines, following])

  const onScroll = (event: UIEvent<HTMLDivElement>): void => {
    const element = event.currentTarget
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight
    setFollowing(distance <= FOLLOW_THRESHOLD_PX)
  }

  const jumpToLatest = (): void => {
    setFollowing(true)
    const element = viewport.current
    if (element !== null) element.scrollTop = element.scrollHeight
  }

  return (
    <aside
      aria-label={t('logs.regionLabel', { name: containerName })}
      className="flex w-[38rem] max-w-full shrink-0 flex-col border-s border-border-subtle bg-surface-raised"
    >
      <header className="flex items-start justify-between gap-3 border-b border-border-subtle px-4 py-3">
        <div className="min-w-0">
          <h2 className="dk-mono truncate text-[13px] text-text-primary">{containerName}</h2>
          <p className="text-[11px] text-text-muted">{t('logs.title')}</p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <PanelTabs view="logs" onChange={setView} />
          <button
            type="button"
            onClick={clear}
            title={t('logs.clear')}
            aria-label={t('logs.clear')}
            className="rounded p-1.5 text-text-muted transition-colors hover:bg-surface-overlay hover:text-text-primary"
          >
            <Eraser size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={jumpToLatest}
            disabled={following}
            title={t('logs.jumpToLatest')}
            aria-label={t('logs.jumpToLatest')}
            className="rounded p-1.5 text-text-muted transition-colors hover:bg-surface-overlay hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ArrowDownToLine size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </button>
          <button
            ref={closeButton}
            type="button"
            onClick={onClose}
            title={t('logs.close')}
            aria-label={t('logs.close')}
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
            size={ICON_SIZE.inline}
            strokeWidth={ICON_STROKE}
            className="mt-0.5 shrink-0 text-status-error"
            aria-hidden="true"
          />
          <p className="text-text-primary">{describeError(error)}</p>
        </div>
      ) : null}

      {truncated ? (
        <p className="border-b border-border-subtle px-4 py-1.5 text-[11px] text-text-muted">
          {t('logs.truncated', { count: LOG_BUFFER_LIMIT })}
        </p>
      ) : null}

      {/* `dk-mono` keeps machine output LTR whatever direction the interface runs in (§9). */}
      <div
        ref={viewport}
        onScroll={onScroll}
        tabIndex={0}
        role="log"
        aria-live="off"
        aria-label={t('logs.outputLabel')}
        className="dk-mono flex-1 overflow-auto py-2 text-[12px] leading-[1.45]"
      >
        {lines.length === 0 ? (
          <p className="px-4 py-2 text-text-muted">
            {status === 'connecting' ? t('logs.connecting') : t('logs.empty')}
          </p>
        ) : (
          lines.map((line) => (
            <LogRow key={line.id} line={line} locale={locale} stderrLabel={t('logs.stderrLabel')} />
          ))
        )}
      </div>

      <footer className="flex items-center justify-between gap-3 border-t border-border-subtle px-4 py-1.5 text-[11px] text-text-muted">
        <span>
          {status === 'ended' ? t('logs.ended') : t('logs.lineCount', { count: lines.length })}
        </span>
        <span>{following ? t('logs.following') : t('logs.paused')}</span>
      </footer>
    </aside>
  )
}
