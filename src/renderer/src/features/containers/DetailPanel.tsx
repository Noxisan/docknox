import { Check, EyeOff, ExternalLink, Pencil, TriangleAlert, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  CONTAINER_NAME_PATTERN,
  type ContainerDetail,
  type PortMapping
} from '@shared/types/container'
import type { DockerError } from '@shared/types/docker-error'
import { CopyButton } from '@renderer/components/CopyButton'
import { ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { useEscapeToClose } from '@renderer/hooks/useEscapeToClose'
import { useConnectionStore } from '@renderer/store/connection'
import { formatPort, formatRelativeTime } from '@renderer/lib/format'
import { PanelHeader } from './PanelHeader'
import { PANEL_BODY_ID } from './PanelTabs'
import { StatusBadge } from './StatusBadge'
import { portOpenUrl } from './port-url'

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

/**
 * The container name, with inline rename (§1). Renaming loses no data and needs no confirm
 * (§7) — it is a frictionless edit: pencil to open, Enter or the check to apply, Escape or
 * the cross to abandon. The name is validated against the daemon's own grammar before the
 * call, so an invalid name is caught here rather than as an engine error.
 */
function RenameField({
  id,
  name,
  onRenamed
}: {
  id: string
  name: string
  onRenamed: (name: string) => void
}): ReactNode {
  const { t } = useTranslation()
  const describeError = useDockerErrorMessage()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const valid = CONTAINER_NAME_PATTERN.test(draft)
  const changed = draft !== name

  const begin = (): void => {
    setDraft(name)
    setError(undefined)
    setEditing(true)
  }
  const cancel = (): void => {
    setEditing(false)
    setError(undefined)
  }
  const commit = async (): Promise<void> => {
    if (!valid || !changed) {
      cancel()
      return
    }
    setBusy(true)
    const result = await window.docknox.containers.act({ kind: 'rename', id, name: draft })
    setBusy(false)
    if (result.ok) {
      onRenamed(draft)
      setEditing(false)
    } else {
      setError(describeError(result.error))
    }
  }

  if (!editing) {
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <span className="dk-mono truncate">{name}</span>
        <button
          type="button"
          title={t('panel.rename')}
          aria-label={t('panel.rename')}
          onClick={begin}
          className="shrink-0 rounded p-0.5 text-text-muted transition-colors hover:text-text-primary"
        >
          <Pencil size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
        </button>
      </span>
    )
  }

  return (
    <span className="flex flex-col gap-1">
      <span className="flex items-center gap-1">
        <input
          // Opening edit mode is itself the focus request — the field appears only on an
          // explicit click, so placing the cursor in it is expected, not a hijack.
          autoFocus
          value={draft}
          disabled={busy}
          aria-label={t('panel.rename')}
          aria-invalid={!valid}
          onChange={(event) => {
            setDraft(event.target.value)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void commit()
            } else if (event.key === 'Escape') {
              // Escape cancels the edit; it must not also close the whole panel.
              event.stopPropagation()
              cancel()
            }
          }}
          className="dk-mono min-w-0 flex-1 rounded border border-border-subtle bg-surface-base px-1.5 py-0.5 text-[12px] text-text-primary"
        />
        <button
          type="button"
          title={t('common.confirm')}
          aria-label={t('common.confirm')}
          disabled={busy || !valid || !changed}
          onClick={() => {
            void commit()
          }}
          className="shrink-0 rounded p-0.5 text-accent transition-colors hover:text-accent-strong disabled:text-text-muted disabled:opacity-50"
        >
          <Check size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
        </button>
        <button
          type="button"
          title={t('common.cancel')}
          aria-label={t('common.cancel')}
          disabled={busy}
          onClick={cancel}
          className="shrink-0 rounded p-0.5 text-text-muted transition-colors hover:text-text-primary"
        >
          <X size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
        </button>
      </span>
      {!valid && draft.length > 0 ? (
        <span className="text-[11px] text-status-error">{t('panel.invalidName')}</span>
      ) : null}
      {error !== undefined ? <span className="text-[11px] text-status-error">{error}</span> : null}
    </span>
  )
}

/**
 * A port in the identity section. When it resolves to a browsable address (a published tcp
 * port — see {@link portOpenUrl}) it opens the service in the system browser via the §8
 * window-open handler, matching the list row; otherwise it is plain text.
 */
function PortTag({ port, openUrl }: { port: PortMapping; openUrl: string | undefined }): ReactNode {
  const { t } = useTranslation()
  const base = `dk-mono rounded px-1.5 py-px text-[11px] ${
    port.publicPort === undefined
      ? 'bg-surface-overlay text-text-muted'
      : 'bg-accent/12 text-accent'
  }`

  if (openUrl !== undefined) {
    const label = t('containers.openPort', { address: openUrl.replace(/^https?:\/\//, '') })
    return (
      <button
        type="button"
        title={label}
        aria-label={label}
        onClick={() => {
          window.open(openUrl, '_blank', 'noopener,noreferrer')
        }}
        className={`${base} inline-flex items-center gap-1 hover:bg-accent/20 hover:underline`}
      >
        {formatPort(port)}
        <ExternalLink size={10} strokeWidth={ICON_STROKE} aria-hidden="true" />
      </button>
    )
  }

  return <span className={base}>{formatPort(port)}</span>
}

export function DetailPanel({
  containerId,
  containerName,
  running,
  onClose
}: {
  containerId: string
  containerName: string
  running: boolean
  onClose: () => void
}): ReactNode {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const describeError = useDockerErrorMessage()
  // Where a published port is reachable depends on the engine's transport (§7); absent when
  // disconnected, in which case ports stay plain text.
  const transport = useConnectionStore((s) =>
    s.state.status === 'connected' ? s.state.context.transport : undefined
  )

  const [detail, setDetail] = useState<ContainerDetail | undefined>(undefined)
  const [error, setError] = useState<DockerError | undefined>(undefined)
  const [loading, setLoading] = useState(true)

  useEscapeToClose(onClose)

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

  // The engine's current name once loaded, so a rename is reflected in the header the moment
  // it succeeds; the prop is only the name the panel was opened with, a fallback until then.
  const displayName = detail?.name ?? containerName

  return (
    <aside
      aria-label={t('panel.detailsFor', { name: displayName })}
      className="flex w-[32rem] max-w-full shrink-0 flex-col border-s border-border-subtle bg-surface-raised"
    >
      <PanelHeader
        title={displayName}
        subtitle={t('panel.details')}
        view="details"
        running={running}
        onClose={onClose}
      />

      <div id={PANEL_BODY_ID} role="tabpanel" className="flex-1 overflow-y-auto">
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
                <Row label={t('panel.fields.name')}>
                  <RenameField
                    id={detail.id}
                    name={detail.name}
                    onRenamed={(name) => {
                      setDetail((current) =>
                        current === undefined ? current : { ...current, name }
                      )
                    }}
                  />
                </Row>
                <Row label={t('panel.fields.id')}>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="dk-mono" title={detail.id}>
                      {detail.shortId}
                    </span>
                    <CopyButton value={detail.id} label={t('common.copyId')} />
                  </span>
                </Row>
                <Row label={t('panel.fields.image')}>
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <span className="dk-mono break-all">{detail.image}</span>
                    <CopyButton value={detail.image} label={t('common.copyImage')} />
                  </span>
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
                        <PortTag
                          key={`${port.protocol}-${port.privatePort}-${port.publicPort ?? 0}`}
                          port={port}
                          openUrl={
                            transport === undefined ? undefined : portOpenUrl(port, transport)
                          }
                        />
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
