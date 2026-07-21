import {
  Boxes,
  ChevronDown,
  ChevronRight,
  HardDrive,
  Network as NetworkIcon,
  Play,
  Power,
  RotateCw,
  ScrollText,
  Square,
  Trash2,
  TriangleAlert
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ComposeProject } from '@shared/types/compose'
import { EmptyState } from '@renderer/components/EmptyState'
import { PageHeader } from '@renderer/components/PageHeader'
import { RefreshButton, SearchInput } from '@renderer/components/PageToolbar'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { ActionButton } from '@renderer/features/containers/ActionButton'
import { StatusBadge } from '@renderer/features/containers/StatusBadge'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { useEngineEvents } from '@renderer/hooks/useEngineEvents'
import { formatPort, formatRelativeTime } from '@renderer/lib/format'
import { useComposeStore } from '@renderer/store/compose'
import { useConnectionStore } from '@renderer/store/connection'
import { useDangerStore } from '@renderer/store/danger'
import { useContainerPanelStore } from '@renderer/store/container-panel'

const RELEVANT_ACTIONS = new Set([
  'create',
  'start',
  'stop',
  'die',
  'kill',
  'destroy',
  'restart',
  'pause',
  'unpause'
])

/**
 * Compose projects (§1, §9).
 *
 * A project is the unit here: one card per project, its services listed inside, and the
 * lifecycle actions applied to the whole thing. Taking a project down is the only action
 * that leaves this page for the confirmation dialog (§7).
 */
function ProjectCard({
  project,
  locale,
  busy,
  onAct,
  onDown,
  onShowLogs
}: {
  project: ComposeProject
  locale: string
  busy: boolean
  onAct: (kind: 'start' | 'stop' | 'restart') => void
  onDown: (removeVolumes: boolean) => void
  onShowLogs: (containerId: string, containerName: string) => void
}): ReactNode {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(true)

  const allRunning = project.running === project.total
  const noneRunning = project.running === 0
  const created = formatRelativeTime(project.createdAtMs, locale)

  return (
    <section className="rounded-lg border border-border-subtle bg-surface-raised">
      <header className="flex items-center gap-3 px-3 py-2.5">
        <button
          type="button"
          onClick={() => {
            setExpanded((value) => !value)
          }}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 text-start"
        >
          {expanded ? (
            <ChevronDown
              size={14}
              strokeWidth={ICON_STROKE}
              aria-hidden="true"
              className="shrink-0 text-text-muted"
            />
          ) : (
            <ChevronRight
              size={14}
              strokeWidth={ICON_STROKE}
              aria-hidden="true"
              className="shrink-0 text-text-muted"
            />
          )}
          <Boxes
            size={16}
            strokeWidth={ICON_STROKE}
            aria-hidden="true"
            className={`shrink-0 ${noneRunning ? 'text-text-muted' : 'text-status-running'}`}
          />
          <span className="flex min-w-0 flex-col">
            <span className="dk-mono truncate text-[13px] text-text-primary">{project.name}</span>
            <span className="text-[11px] text-text-muted">
              {t('compose.runningOf', { running: project.running, total: project.total })}
              {created === null || created === undefined ? '' : ` · ${created}`}
            </span>
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-2 text-[11px] text-text-muted">
          {project.networks.length > 0 ? (
            <span className="inline-flex items-center gap-1" title={project.networks.join('\n')}>
              <NetworkIcon size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
              {project.networks.length}
            </span>
          ) : null}
          {project.volumes.length > 0 ? (
            <span
              className="inline-flex items-center gap-1"
              title={project.volumes.map((volume) => volume.name).join('\n')}
            >
              <HardDrive size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
              {project.volumes.length}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <ActionButton
            icon={Play}
            tone="start"
            label={t('compose.actions.start')}
            disabled={busy || allRunning}
            onClick={() => {
              onAct('start')
            }}
          />
          <ActionButton
            icon={Square}
            tone="stop"
            label={t('compose.actions.stop')}
            disabled={busy || noneRunning}
            onClick={() => {
              onAct('stop')
            }}
          />
          <ActionButton
            icon={RotateCw}
            tone="restart"
            label={t('compose.actions.restart')}
            disabled={busy}
            onClick={() => {
              onAct('restart')
            }}
          />

          {/* §9: destructive controls stay apart from the frequent benign ones. */}
          <span aria-hidden="true" className="mx-1 h-4 w-px bg-border-subtle" />

          {/* Down removes containers and the network; the engine keeps the data. */}
          <button
            type="button"
            onClick={() => {
              onDown(false)
            }}
            disabled={busy}
            title={t('compose.actions.downHint')}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] text-status-error/80 transition-colors hover:bg-status-error/15 hover:text-status-error disabled:opacity-30"
          >
            <Power size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
            {t('compose.actions.down')}
          </button>

          {/* This one deletes the volumes with it, so it does not get to look like the one
              beside it — and it says how many it would take (§7). */}
          <button
            type="button"
            onClick={() => {
              onDown(true)
            }}
            disabled={busy || project.volumes.length === 0}
            title={t('compose.actions.downVolumesHint')}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] text-status-error ring-1 ring-inset ring-status-error/40 transition-colors hover:bg-status-error/15 hover:ring-status-error disabled:text-text-muted disabled:opacity-30 disabled:ring-border-subtle"
          >
            <Trash2 size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
            {t('compose.actions.downVolumes')}
            {project.volumes.length > 0 ? (
              <span className="dk-mono text-[11px] opacity-80">{project.volumes.length}</span>
            ) : null}
          </button>
        </div>
      </header>

      {expanded ? (
        <table className="w-full table-fixed border-collapse border-t border-border-subtle">
          <colgroup>
            <col className="w-[12rem]" />
            <col />
            <col className="w-[9rem]" />
            <col className="w-[11rem]" />
            <col className="w-[4rem]" />
          </colgroup>
          <tbody>
            {project.services.map((service) => (
              <tr key={service.containerId} className="border-b border-border-subtle last:border-0">
                <td className="py-1.5 ps-9 pe-3">
                  <span className="dk-mono truncate text-[12px] text-text-primary">
                    {service.name}
                  </span>
                </td>
                <td className="dk-mono truncate py-1.5 pe-3 text-[11px] text-text-muted">
                  {service.image}
                </td>
                <td className="py-1.5 pe-3">
                  <StatusBadge state={service.state} health={service.health} />
                </td>
                <td className="dk-mono py-1.5 pe-3 text-[11px] text-text-muted">
                  {service.ports.length === 0
                    ? '—'
                    : service.ports
                        .filter((port) => port.publicPort !== undefined)
                        .slice(0, 2)
                        .map((port) => formatPort(port))
                        .join(', ') || '—'}
                </td>
                <td className="py-1.5 pe-3">
                  <div className="flex justify-end">
                    <ActionButton
                      icon={ScrollText}
                      tone="inspect"
                      label={t('containers.actions.logs')}
                      onClick={() => {
                        onShowLogs(service.containerId, service.containerName)
                      }}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </section>
  )
}

export function ComposePage(): ReactNode {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const connectionStatus = useConnectionStore((s) => s.state.status)
  const { items, loading, error, busy, load, act, clear } = useComposeStore()
  const present = useDangerStore((s) => s.present)
  const describeError = useDockerErrorMessage()
  const openPanel = useContainerPanelStore((s) => s.open)

  const [filter, setFilter] = useState('')

  useEffect(() => {
    if (connectionStatus === 'connected') {
      void load()
    } else {
      clear()
    }
  }, [connectionStatus, load, clear])

  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current !== undefined) clearTimeout(refreshTimer.current)
    refreshTimer.current = setTimeout(() => {
      void load()
    }, 200)
  }, [load])

  useEffect(
    () => () => {
      if (refreshTimer.current !== undefined) clearTimeout(refreshTimer.current)
    },
    []
  )

  useEngineEvents(
    useCallback(
      (event) => {
        if (event.type === 'container' && RELEVANT_ACTIONS.has(event.action)) scheduleRefresh()
      },
      [scheduleRefresh]
    )
  )

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    if (needle.length === 0) return items

    return items.filter(
      (project) =>
        project.name.toLowerCase().includes(needle) ||
        project.services.some(
          (service) =>
            service.name.toLowerCase().includes(needle) ||
            service.image.toLowerCase().includes(needle)
        )
    )
  }, [items, filter])

  const totals = useMemo(
    () => ({
      running: items.reduce((sum, project) => sum + project.running, 0),
      services: items.reduce((sum, project) => sum + project.total, 0)
    }),
    [items]
  )

  const requestDown = (project: string, removeVolumes: boolean): void => {
    void (async () => {
      const result = await window.docknox.compose.requestDown({ project, removeVolumes })
      if (result.ok) present(result.value)
    })()
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <PageHeader
        icon={Boxes}
        title={t('nav.compose')}
        summary={t('compose.summary', {
          count: items.length,
          running: totals.running,
          services: totals.services
        })}
        search={
          <SearchInput
            value={filter}
            onChange={setFilter}
            placeholder={t('compose.filterPlaceholder')}
          />
        }
        actions={<RefreshButton onClick={() => void load()} busy={loading} />}
      />

      {error !== undefined ? (
        <div
          role="alert"
          className="mx-6 mt-4 flex items-start gap-2 rounded-md border border-status-error bg-surface-raised p-3"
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

      <div className="flex-1 overflow-auto p-4">
        {visible.length === 0 ? (
          <EmptyState
            icon={Boxes}
            title={items.length === 0 ? t('compose.emptyTitle') : t('compose.noMatchesTitle')}
            body={items.length === 0 ? t('compose.emptyBody') : t('compose.noMatchesBody')}
          />
        ) : (
          <div className="flex flex-col gap-3">
            {visible.map((project) => (
              <ProjectCard
                key={project.name}
                project={project}
                locale={locale}
                busy={busy.has(project.name)}
                onAct={(kind) => {
                  void act({ kind, project: project.name })
                }}
                onDown={(removeVolumes) => {
                  requestDown(project.name, removeVolumes)
                }}
                onShowLogs={(containerId, containerName) => {
                  // The panel lives in the container list; App follows the target there.
                  openPanel({ id: containerId, name: containerName }, 'logs')
                }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
