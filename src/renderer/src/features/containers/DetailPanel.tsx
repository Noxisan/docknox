import { EyeOff, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ContainerDetail } from '@shared/types/container'
import type { DockerError } from '@shared/types/docker-error'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { formatPort, formatRelativeTime } from '@renderer/lib/format'
import { useContainerPanelStore } from '@renderer/store/container-panel'
import { PanelTabs } from './PanelTabs'
import { StatusBadge } from './StatusBadge'

/**
 * What the engine knows about one container (§9).
 *
 * This is the only place the app shows a container's full inspect output, so the two
 * things that decide "why is this thing not working" lead: how it exited, and what it has
 * mounted. Environment variables are listed by name only — inspect returns their values,
 * and container environments routinely hold credentials, so the main process never sends
 * them across the boundary at all (§8).
 */

function Row({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <div className="flex items-baseline gap-3 py-1">
      <dt className="w-32 shrink-0 text-[11px] text-text-muted">{label}</dt>
      <dd className="min-w-0 flex-1 text-[12px] text-text-primary">{children}</dd>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }): ReactNode {
  return (
    <section className="border-t border-border-subtle px-4 py-3 first:border-t-0">
      <h3 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
        {title}
      </h3>
      {children}
    </section>
  )
}

export function DetailPanel({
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

  const [detail, setDetail] = useState<ContainerDetail | undefined>(undefined)
  const [error, setError] = useState<DockerError | undefined>(undefined)
  const [loading, setLoading] = useState(true)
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
    let cancelled = false
    setLoading(true)
    setError(undefined)

    void window.docknox.containers.inspect(containerId).then((result) => {
      // The container can be removed while its detail is in flight; applying a stale
      // result would show a container that no longer exists.
      if (cancelled) return
      setLoading(false)
      if (result.ok) setDetail(result.value)
      else setError(result.error)
    })

    return () => {
      cancelled = true
    }
  }, [containerId])

  const absolute = (ms: number | undefined): string | undefined =>
    ms === undefined || ms <= 0 ? undefined : new Date(ms).toLocaleString(locale)

  return (
    <aside
      aria-label={t('panel.detailsFor', { name: containerName })}
      className="flex w-[32rem] max-w-full shrink-0 flex-col border-s border-border-subtle bg-surface-raised"
    >
      <header className="flex items-center justify-between gap-3 border-b border-border-subtle px-4 py-3">
        <div className="min-w-0">
          <h2 className="dk-mono truncate text-[13px] text-text-primary">{containerName}</h2>
          <p className="text-[11px] text-text-muted">{t('panel.details')}</p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <PanelTabs view="details" onChange={setView} />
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

      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <p className="px-4 py-3 text-text-muted">{t('panel.loading')}</p>
        ) : error !== undefined ? (
          <p role="alert" className="flex items-start gap-2 px-4 py-3 text-status-error">
            <TriangleAlert
              size={14}
              strokeWidth={ICON_STROKE}
              aria-hidden="true"
              className="mt-0.5 shrink-0"
            />
            {describeError(error)}
          </p>
        ) : detail === undefined ? null : (
          <>
            <Section title={t('panel.sections.state')}>
              <dl>
                <Row label={t('panel.fields.status')}>
                  <StatusBadge state={detail.state} health={detail.health} />
                </Row>
                {detail.state === 'exited' ? (
                  <Row label={t('panel.fields.exitCode')}>
                    <span
                      className={`dk-mono ${
                        detail.exitCode === 0 ? 'text-text-primary' : 'text-status-error'
                      }`}
                    >
                      {detail.exitCode ?? '—'}
                    </span>
                  </Row>
                ) : null}
                {detail.oomKilled ? (
                  // The one failure people misdiagnose for hours, so it is stated outright.
                  <Row label={t('panel.fields.oom')}>
                    <span className="text-status-error">{t('panel.oomKilled')}</span>
                  </Row>
                ) : null}
                <Row label={t('panel.fields.restarts')}>{detail.restartCount}</Row>
                <Row label={t('panel.fields.started')}>
                  <span title={absolute(detail.startedAtMs)}>
                    {(detail.startedAtMs === undefined
                      ? undefined
                      : formatRelativeTime(detail.startedAtMs, locale)) ?? '—'}
                  </span>
                </Row>
                {detail.finishedAtMs !== undefined ? (
                  <Row label={t('panel.fields.finished')}>
                    <span title={absolute(detail.finishedAtMs)}>
                      {formatRelativeTime(detail.finishedAtMs, locale) ?? '—'}
                    </span>
                  </Row>
                ) : null}
              </dl>
            </Section>

            <Section title={t('panel.sections.identity')}>
              <dl>
                <Row label={t('panel.fields.id')}>
                  <span className="dk-mono" title={detail.id}>
                    {detail.shortId}
                  </span>
                </Row>
                <Row label={t('panel.fields.image')}>
                  <span className="dk-mono break-all">{detail.image}</span>
                </Row>
                <Row label={t('panel.fields.platform')}>{detail.platform}</Row>
                <Row label={t('panel.fields.created')}>
                  <span title={absolute(detail.createdAtMs)}>
                    {formatRelativeTime(detail.createdAtMs, locale) ?? '—'}
                  </span>
                </Row>
                {detail.compose !== undefined ? (
                  <Row label={t('panel.fields.compose')}>
                    <span className="dk-mono">
                      {detail.compose.project} · {detail.compose.service}
                    </span>
                  </Row>
                ) : null}
                <Row label={t('panel.fields.command')}>
                  <span className="dk-mono break-all text-[11px]">{detail.command || '—'}</span>
                </Row>
              </dl>
            </Section>

            <Section title={t('panel.sections.network')}>
              <dl>
                <Row label={t('panel.fields.networks')}>
                  {detail.networks.length === 0 ? '—' : detail.networks.join(', ')}
                </Row>
                <Row label={t('panel.fields.ports')}>
                  {detail.ports.length === 0 ? (
                    '—'
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {detail.ports.map((port) => (
                        <span
                          key={`${port.protocol}-${port.privatePort}-${port.publicPort ?? 0}`}
                          className={`dk-mono rounded px-1.5 py-px text-[11px] ${
                            port.publicPort === undefined
                              ? 'bg-surface-overlay text-text-muted'
                              : 'bg-accent/12 text-accent'
                          }`}
                        >
                          {formatPort(port)}
                        </span>
                      ))}
                    </div>
                  )}
                </Row>
              </dl>
            </Section>

            <Section title={t('panel.sections.mounts')}>
              {detail.mounts.length === 0 ? (
                <p className="text-[11px] text-text-muted">{t('panel.noMounts')}</p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {detail.mounts.map((mount) => (
                    <li key={`${mount.type}-${mount.destination}`} className="flex flex-col">
                      <span className="dk-mono text-[12px] text-text-primary">
                        {mount.destination}
                      </span>
                      <span className="dk-mono truncate text-[11px] text-text-muted">
                        {mount.name ?? mount.source} · {mount.type} ·{' '}
                        {mount.readOnly ? t('panel.readOnly') : t('panel.readWrite')}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title={t('panel.sections.environment')}>
              {detail.envNames.length === 0 ? (
                <p className="text-[11px] text-text-muted">{t('panel.noEnv')}</p>
              ) : (
                <>
                  <ul className="flex flex-wrap gap-1">
                    {detail.envNames.map((name) => (
                      <li
                        key={name}
                        className="dk-mono rounded bg-surface-overlay px-1.5 py-px text-[11px] text-text-muted"
                      >
                        {name}
                      </li>
                    ))}
                  </ul>
                  {/* Not a limitation to apologise for — it is the point (§8). */}
                  <p className="mt-2 flex items-start gap-1.5 text-[11px] text-text-muted">
                    <EyeOff
                      size={12}
                      strokeWidth={ICON_STROKE}
                      aria-hidden="true"
                      className="mt-0.5 shrink-0"
                    />
                    {t('panel.envHidden')}
                  </p>
                </>
              )}
            </Section>
          </>
        )}
      </div>
    </aside>
  )
}
