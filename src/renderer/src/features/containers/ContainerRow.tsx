import {
  Boxes,
  ExternalLink,
  Pause,
  Play,
  RotateCw,
  ScrollText,
  Square,
  Trash2
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ContainerAction, ContainerSummary, PortMapping } from '@shared/types/container'
import type { EngineTransport } from '@shared/types/engine'
import type { ContainerStats } from '@shared/types/stream'
import { ICON_STROKE } from '@renderer/components/resource-icons'
import { formatBytes, formatPort, formatRelativeTime } from '@renderer/lib/format'
import { ActionButton } from './ActionButton'
import { StatusBadge } from './StatusBadge'
import { portOpenUrl } from './port-url'

/** How many port chips fit on one line before the rest collapse into a count. */
const PORTS_SHOWN = 2

/**
 * Splits `registry/repo:tag` so the tag can be set apart from the repository.
 *
 * The colon of a registry port (`localhost:5000/app`) is not a tag separator, so only a
 * colon after the last slash counts.
 */
export function splitImage(image: string): { repository: string; tag: string | undefined } {
  const lastSlash = image.lastIndexOf('/')
  const colon = image.indexOf(':', lastSlash + 1)
  if (colon === -1) return { repository: image, tag: undefined }
  return { repository: image.slice(0, colon), tag: image.slice(colon + 1) }
}

/**
 * The chip drops the `/tcp` that nearly every port carries and keeps it only where it
 * says something — udp, sctp. The full mapping stays in the cell's tooltip.
 */
function compactPort(port: PortMapping): string {
  const target =
    port.protocol === 'tcp' ? String(port.privatePort) : `${port.privatePort}/${port.protocol}`
  return port.publicPort === undefined ? target : `${port.publicPort}→${target}`
}

function PortChip({
  port,
  openUrl
}: {
  port: PortMapping
  openUrl: string | undefined
}): ReactNode {
  const { t } = useTranslation()
  const published = port.publicPort !== undefined

  // A published port is reachable from the host — the one fact worth spotting at a glance,
  // so it carries the accent while an internal-only port stays quiet.
  const base = `dk-mono shrink-0 rounded px-1.5 py-px text-[11px] ${
    published ? 'bg-accent/12 text-accent' : 'bg-surface-overlay text-text-muted'
  }`

  // A published http-capable port becomes a link to it. window.open is caught by the main
  // process and handed to the system browser (§8) — the renderer never navigates itself.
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
        {compactPort(port)}
        <ExternalLink size={10} strokeWidth={ICON_STROKE} aria-hidden="true" />
      </button>
    )
  }

  return <span className={base}>{compactPort(port)}</span>
}

export function ContainerRow({
  container,
  locale,
  busy,
  selected,
  stats,
  transport,
  onAct,
  onShowLogs,
  onShowDetails,
  onRemove
}: {
  container: ContainerSummary
  locale: string
  busy: boolean
  selected: boolean
  /** Absent until the first sample arrives, or for a container that is not running. */
  stats: ContainerStats | undefined
  /** The active engine's transport, so a published port can resolve a reachable URL; absent
   *  when disconnected, in which case ports stay plain text. */
  transport: EngineTransport | undefined
  onAct: (action: ContainerAction) => void
  onShowLogs: (id: string) => void
  onShowDetails: (id: string) => void
  onRemove: (container: ContainerSummary) => void
}): ReactNode {
  const { t } = useTranslation()

  const isRunning = container.state === 'running'
  const isPaused = container.state === 'paused'
  const isLive = isRunning || isPaused
  const created = formatRelativeTime(container.createdAtMs, locale)
  const { repository, tag } = splitImage(container.image)
  // Published ports first: they are the ones reachable from the host, so they earn the
  // two visible slots before the rest collapse into a count.
  const ordered = [...container.ports].sort(
    (a, b) => Number(b.publicPort !== undefined) - Number(a.publicPort !== undefined)
  )
  const shownPorts = ordered.slice(0, PORTS_SHOWN)
  const hiddenPorts = ordered.length - shownPorts.length

  return (
    <tr
      className={`border-b border-border-subtle transition-colors ${
        selected ? 'bg-surface-overlay' : 'hover:bg-surface-raised'
      }`}
    >
      {/* The selected row carries an accent edge rather than a heavier fill, so the table
          keeps one visual weight while still saying which row the panel belongs to. */}
      <td
        className={`whitespace-nowrap border-s-2 py-2 ps-3 pe-3 ${
          selected ? 'border-s-accent' : 'border-s-transparent'
        }`}
      >
        <StatusBadge state={container.state} health={container.health} />
      </td>

      <td className="py-2 pe-3">
        <div className="flex flex-col gap-0.5">
          {/* The name is the way in: clicking a row's identity to see what it is beats
              hunting for an info icon. */}
          <button
            type="button"
            onClick={() => {
              onShowDetails(container.id)
            }}
            title={t('containers.actions.details')}
            className="dk-mono truncate text-start text-[13px] text-text-primary hover:text-accent"
          >
            {container.name}
          </button>
          <div className="flex items-center gap-2 text-[11px] text-text-muted">
            <span className="dk-mono">{container.shortId}</span>
            {container.compose !== undefined ? (
              <span
                className="inline-flex min-w-0 items-center gap-1 rounded bg-surface-overlay px-1.5 py-px"
                title={`${container.compose.project} · ${container.compose.service}`}
              >
                <Boxes size={11} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <span className="truncate">{container.compose.project}</span>
              </span>
            ) : null}
          </div>
        </div>
      </td>

      <td className="py-2 pe-3">
        <div className="flex min-w-0 items-baseline gap-1.5" title={container.image}>
          <span className="dk-mono truncate text-[12px] text-text-muted">{repository}</span>
          {tag !== undefined ? (
            // Capped so a long tag (`php8.3-node22-caddy`) cannot squeeze the repository
            // name down to an ellipsis — the repository is the part people read first.
            <span className="dk-mono max-w-[50%] truncate rounded bg-surface-overlay px-1.5 py-px text-[11px] text-text-muted">
              {tag}
            </span>
          ) : null}
        </div>
      </td>

      <td className="py-2 pe-3">
        {container.ports.length === 0 ? (
          <span className="text-[11px] text-text-muted">—</span>
        ) : (
          // One line only: a container publishing a dozen ports must not make its row three
          // times as tall as its neighbours (§9).
          <div
            className="flex items-center gap-1 overflow-hidden"
            title={ordered.map((port) => formatPort(port)).join('\n')}
          >
            {shownPorts.map((port) => (
              <PortChip
                key={`${port.protocol}-${port.privatePort}-${port.publicPort ?? 0}`}
                port={port}
                openUrl={transport === undefined ? undefined : portOpenUrl(port, transport)}
              />
            ))}
            {hiddenPorts > 0 ? (
              <span className="shrink-0 text-[11px] text-text-muted">
                {t('containers.morePorts', { count: hiddenPorts })}
              </span>
            ) : null}
          </div>
        )}
      </td>

      {/* Live values, so the cell is sized for its widest reading and the figures are
          tabular: a number that changes must not shift the column beside it (§9). */}
      <td className="whitespace-nowrap py-2 pe-3">
        {stats === undefined ? (
          <span className="text-[11px] text-text-muted">—</span>
        ) : (
          <div className="flex flex-col leading-tight">
            <span className="dk-mono text-[12px] tabular-nums text-text-primary">
              {stats.cpuPercent.toFixed(1)} %
            </span>
            <span className="dk-mono text-[11px] tabular-nums text-text-muted">
              {formatBytes(stats.memoryBytes, locale)}
            </span>
          </div>
        )}
      </td>

      <td className="whitespace-nowrap py-2 pe-3 text-[11px] text-text-muted">{created ?? '—'}</td>

      <td className="py-2 pe-3">
        <div className="flex items-center justify-end gap-0.5">
          {isLive ? (
            <ActionButton
              icon={Square}
              tone="stop"
              label={t('containers.actions.stop')}
              disabled={busy}
              onClick={() => {
                onAct({ kind: 'stop', id: container.id })
              }}
            />
          ) : (
            <ActionButton
              icon={Play}
              tone="start"
              label={t('containers.actions.start')}
              disabled={busy}
              onClick={() => {
                onAct({ kind: 'start', id: container.id })
              }}
            />
          )}

          <ActionButton
            icon={Pause}
            tone="pause"
            label={isPaused ? t('containers.actions.unpause') : t('containers.actions.pause')}
            disabled={busy || !isLive}
            onClick={() => {
              onAct({ kind: isPaused ? 'unpause' : 'pause', id: container.id })
            }}
          />

          <ActionButton
            icon={RotateCw}
            tone="restart"
            label={t('containers.actions.restart')}
            disabled={busy}
            onClick={() => {
              onAct({ kind: 'restart', id: container.id })
            }}
          />

          {/* Logs read from a stopped container too — the engine keeps what it wrote, so
              this is never disabled. */}
          <ActionButton
            icon={ScrollText}
            tone="inspect"
            label={t('containers.actions.logs')}
            active={selected}
            onClick={() => {
              onShowLogs(container.id)
            }}
          />

          {/* §9: a destructive control never sits flush against a frequent benign one. The
              rule is separation, not just a red tint. */}
          <span aria-hidden="true" className="mx-1 h-4 w-px bg-border-subtle" />

          <ActionButton
            icon={Trash2}
            tone="destructive"
            label={t('containers.actions.remove')}
            disabled={busy}
            onClick={() => {
              onRemove(container)
            }}
          />
        </div>
      </td>
    </tr>
  )
}
