import { TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { formatBytes } from '@renderer/lib/format'
import { useContainerPanelStore } from '@renderer/store/container-panel'
import { PanelTabs } from './PanelTabs'
import { useContainerStats } from './useContainerStats'

/**
 * Live resource use for one container (§9).
 *
 * Values update in place and the layout never reflows — a number that moves is easier to
 * read than a row that jumps. The sparkline is drawn from the samples already held for the
 * session rather than any stored history, because docknox keeps no metrics of its own.
 */

/** A minimal CPU trace: enough to see a spike, not a chart library. */
function Sparkline({ samples, label }: { samples: readonly number[]; label: string }): ReactNode {
  if (samples.length < 2) return null

  const peak = Math.max(...samples, 1)
  const step = 100 / (samples.length - 1)
  const points = samples
    .map(
      (value, index) => `${(index * step).toFixed(2)},${(100 - (value / peak) * 100).toFixed(2)}`
    )
    .join(' ')

  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
      className="h-10 w-full"
    >
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
        className="text-accent"
      />
    </svg>
  )
}

function Metric({
  label,
  value,
  detail
}: {
  label: string
  value: string
  detail?: string | undefined
}): ReactNode {
  return (
    <div className="rounded-md border border-border-subtle bg-surface-base px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">{label}</p>
      {/* Tabular figures so a changing value does not shift the ones beside it. */}
      <p className="dk-mono text-[15px] text-text-primary tabular-nums">{value}</p>
      {detail !== undefined ? <p className="text-[11px] text-text-muted">{detail}</p> : null}
    </div>
  )
}

export function StatsPanel({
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
  const setView = useContainerPanelStore((s) => s.setView)
  const { stats, history, error, waiting } = useContainerStats(containerId)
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

  const percent = (value: number): string => `${value.toFixed(1)} %`
  const sample = stats

  return (
    <aside
      aria-label={t('panel.statsFor', { name: containerName })}
      className="flex w-[32rem] max-w-full shrink-0 flex-col border-s border-border-subtle bg-surface-raised"
    >
      <header className="flex items-center justify-between gap-3 border-b border-border-subtle px-4 py-3">
        <div className="min-w-0">
          <h2 className="dk-mono truncate text-[13px] text-text-primary">{containerName}</h2>
          <p className="text-[11px] text-text-muted">{t('panel.stats')}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <PanelTabs view="stats" onChange={setView} />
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

      <div className="flex-1 overflow-y-auto p-4">
        {error !== undefined ? (
          <p role="alert" className="flex items-start gap-2 text-status-error">
            <TriangleAlert
              size={14}
              strokeWidth={ICON_STROKE}
              aria-hidden="true"
              className="mt-0.5 shrink-0"
            />
            {describeError(error)}
          </p>
        ) : sample === undefined ? (
          <p className="text-text-muted">
            {/* A stopped container reports nothing at all, which is a state, not a wait. */}
            {waiting ? t('panel.statsWaiting') : t('panel.statsNone')}
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-2">
              <Metric
                label={t('panel.metrics.cpu')}
                value={percent(sample.cpuPercent)}
                detail={t('panel.metrics.cpuHint')}
              />
              <Metric
                label={t('panel.metrics.memory')}
                value={formatBytes(sample.memoryBytes, locale)}
                detail={
                  sample.memoryLimitBytes > 0
                    ? t('panel.metrics.ofLimit', {
                        limit: formatBytes(sample.memoryLimitBytes, locale),
                        percent: sample.memoryPercent.toFixed(1)
                      })
                    : undefined
                }
              />
              <Metric
                label={t('panel.metrics.network')}
                value={`↓ ${formatBytes(sample.networkRxBytes, locale)}`}
                detail={`↑ ${formatBytes(sample.networkTxBytes, locale)}`}
              />
              <Metric
                label={t('panel.metrics.block')}
                value={`↓ ${formatBytes(sample.blockReadBytes, locale)}`}
                detail={`↑ ${formatBytes(sample.blockWriteBytes, locale)}`}
              />
            </div>

            <div>
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                {t('panel.metrics.cpuTrace')}
              </p>
              <Sparkline
                samples={history.map((entry) => entry.cpuPercent)}
                label={t('panel.metrics.cpuTrace')}
              />
              <p className="text-[11px] text-text-muted">
                {t('panel.metrics.samples', { count: history.length })}
              </p>
            </div>

            {sample.pids > 0 ? (
              <p className="text-[11px] text-text-muted">
                {t('panel.metrics.processes', { count: sample.pids })}
              </p>
            ) : null}
          </div>
        )}
      </div>
    </aside>
  )
}
