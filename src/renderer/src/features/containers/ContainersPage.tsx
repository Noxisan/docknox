import {
  ArrowDown,
  ArrowUp,
  Container as ContainerIcon,
  Pause,
  Play,
  RefreshCw,
  RotateCw,
  ScrollText,
  Search,
  Square,
  Trash2,
  TriangleAlert
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ContainerAction, ContainerSummary } from '@shared/types/container'
import { EmptyState } from '@renderer/components/EmptyState'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { useEngineEvents } from '@renderer/hooks/useEngineEvents'
import { formatPort, formatRelativeTime } from '@renderer/lib/format'
import { useConnectionStore } from '@renderer/store/connection'
import { useContainersStore } from '@renderer/store/containers'
import { useDangerStore } from '@renderer/store/danger'
import { LogPanel } from './LogPanel'
import { StatusBadge } from './StatusBadge'

type SortKey = 'name' | 'state' | 'created'

/** Running first, then anything transitional, then the inert states. */
const STATE_ORDER: Record<ContainerSummary['state'], number> = {
  running: 0,
  restarting: 1,
  removing: 2,
  paused: 3,
  created: 4,
  exited: 5,
  dead: 6
}

/** Events that change what the list should show. */
const RELEVANT_ACTIONS = new Set([
  'create',
  'start',
  'stop',
  'die',
  'kill',
  'pause',
  'unpause',
  'restart',
  'destroy',
  'rename',
  'update'
])

function IconButton({
  icon: Icon,
  label,
  onClick,
  disabled = false,
  destructive = false,
  active
}: {
  icon: typeof Play
  label: string
  onClick: () => void
  disabled?: boolean
  destructive?: boolean
  /**
   * Set only on toggle-like actions whose surface can be open. Left undefined elsewhere so
   * one-shot actions are not announced as pressable toggles.
   */
  active?: boolean
}): ReactNode {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={`rounded p-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-30 ${
        destructive
          ? 'text-text-muted hover:bg-status-error/15 hover:text-status-error'
          : active === true
            ? 'bg-surface-overlay text-accent'
            : 'text-text-muted hover:bg-surface-overlay hover:text-text-primary'
      }`}
    >
      <Icon size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
    </button>
  )
}

export function ContainersPage(): ReactNode {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const connectionStatus = useConnectionStore((s) => s.state.status)
  const { items, loading, error, busy, load, act, clear } = useContainersStore()
  const present = useDangerStore((s) => s.present)
  const describeError = useDockerErrorMessage()

  const [filter, setFilter] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('state')
  const [ascending, setAscending] = useState(true)
  const [logsForId, setLogsForId] = useState<string | undefined>(undefined)

  useEffect(() => {
    if (connectionStatus === 'connected') {
      void load()
    } else {
      clear()
    }
  }, [connectionStatus, load, clear])

  // A burst of engine events (a compose project starting) should cost one refresh, not one
  // per event, so reloads are coalesced onto a short trailing window.
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current !== undefined) clearTimeout(refreshTimer.current)
    refreshTimer.current = setTimeout(() => {
      void load()
    }, 150)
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
    const filtered =
      needle.length === 0
        ? items
        : items.filter(
            (c) =>
              c.name.toLowerCase().includes(needle) ||
              c.image.toLowerCase().includes(needle) ||
              c.shortId.includes(needle) ||
              (c.compose?.project.toLowerCase().includes(needle) ?? false)
          )

    const direction = ascending ? 1 : -1
    return [...filtered].sort((a, b) => {
      switch (sortKey) {
        case 'name':
          return a.name.localeCompare(b.name, locale) * direction
        case 'created':
          return (a.createdAtMs - b.createdAtMs) * direction
        case 'state':
          return (
            (STATE_ORDER[a.state] - STATE_ORDER[b.state] || a.name.localeCompare(b.name, locale)) *
            direction
          )
      }
    })
  }, [items, filter, sortKey, ascending, locale])

  // Derived rather than stored, so a container that is removed on the engine takes its log
  // panel with it instead of leaving a view onto something that no longer exists.
  const logsFor = useMemo(
    () => (logsForId === undefined ? undefined : items.find((c) => c.id === logsForId)),
    [items, logsForId]
  )

  const closeLogs = useCallback(() => {
    setLogsForId(undefined)
  }, [])

  const toggleSort = (key: SortKey): void => {
    if (key === sortKey) setAscending((value) => !value)
    else {
      setSortKey(key)
      setAscending(true)
    }
  }

  const requestRemove = async (container: ContainerSummary): Promise<void> => {
    const result = await window.docknox.containers.requestRemove({
      ids: [container.id],
      // A running container needs force; the plan says so, and the user still confirms.
      force: container.state === 'running' || container.state === 'paused',
      removeVolumes: false
    })
    if (result.ok) present(result.value)
  }

  const runAction = (action: ContainerAction): void => {
    void act(action)
  }

  const SortHeader = ({ label, sortKey: key }: { label: string; sortKey: SortKey }): ReactNode => (
    <th scope="col" className="px-3 py-2 text-start font-medium">
      <button
        type="button"
        onClick={() => {
          toggleSort(key)
        }}
        className="inline-flex items-center gap-1 hover:text-text-primary"
        aria-sort={sortKey === key ? (ascending ? 'ascending' : 'descending') : 'none'}
      >
        {label}
        {sortKey === key ? (
          ascending ? (
            <ArrowUp size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
          ) : (
            <ArrowDown size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
          )
        ) : null}
      </button>
    </th>
  )

  return (
    <div className="flex h-full overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex items-center justify-between gap-4 border-b border-border-subtle px-6 py-4">
          <div>
            <h1 className="text-base font-medium text-text-primary">{t('nav.containers')}</h1>
            <p className="text-text-muted">{t('containers.subtitle', { count: items.length })}</p>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search
                size={14}
                strokeWidth={ICON_STROKE}
                aria-hidden="true"
                className="pointer-events-none absolute inset-inline-start-2 top-1/2 -translate-y-1/2 text-text-muted"
                style={{ insetInlineStart: '0.5rem' }}
              />
              <input
                type="search"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value)
                }}
                placeholder={t('containers.filterPlaceholder')}
                aria-label={t('containers.filterPlaceholder')}
                className="w-56 rounded-md border border-border-subtle bg-surface-raised py-1.5 pe-2 text-text-primary placeholder:text-text-muted focus:border-accent"
                style={{ paddingInlineStart: '1.75rem' }}
              />
            </div>
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              aria-label={t('system.refresh')}
              title={t('system.refresh')}
              className="rounded-md border border-border-subtle p-2 text-text-muted transition-colors hover:border-accent hover:text-text-primary disabled:opacity-40"
            >
              <RefreshCw
                size={ICON_SIZE.inline}
                strokeWidth={ICON_STROKE}
                className={loading ? 'animate-spin' : ''}
                aria-hidden="true"
              />
            </button>
          </div>
        </header>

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

        <div className="flex-1 overflow-auto">
          {visible.length === 0 ? (
            <EmptyState
              icon={ContainerIcon}
              title={
                items.length === 0 ? t('containers.emptyTitle') : t('containers.noMatchesTitle')
              }
              body={items.length === 0 ? t('containers.emptyBody') : t('containers.noMatchesBody')}
            />
          ) : (
            <table className="w-full border-collapse">
              <thead className="sticky top-0 bg-surface-base text-[11px] uppercase tracking-wide text-text-muted">
                <tr className="border-b border-border-subtle">
                  <SortHeader label={t('containers.columns.status')} sortKey="state" />
                  <SortHeader label={t('containers.columns.name')} sortKey="name" />
                  <th scope="col" className="px-3 py-2 text-start font-medium">
                    {t('containers.columns.image')}
                  </th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">
                    {t('containers.columns.ports')}
                  </th>
                  <SortHeader label={t('containers.columns.created')} sortKey="created" />
                  <th scope="col" className="px-3 py-2 text-end font-medium">
                    {t('containers.columns.actions')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((container) => {
                  const isBusy = busy.has(container.id)
                  const isRunning = container.state === 'running'
                  const isPaused = container.state === 'paused'
                  const created = formatRelativeTime(container.createdAtMs, locale)

                  return (
                    <tr
                      key={container.id}
                      className="border-b border-border-subtle hover:bg-surface-raised"
                    >
                      <td className="whitespace-nowrap px-3 py-1.5">
                        <StatusBadge state={container.state} health={container.health} />
                      </td>

                      <td className="px-3 py-1.5">
                        <div className="flex flex-col">
                          <span className="dk-mono text-[12px] text-text-primary">
                            {container.name}
                          </span>
                          {container.compose !== undefined ? (
                            <span className="text-[11px] text-text-muted">
                              {container.compose.project} · {container.compose.service}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="dk-mono max-w-xs truncate px-3 py-1.5 text-[12px] text-text-muted">
                        {container.image}
                      </td>

                      <td className="dk-mono px-3 py-1.5 text-[11px] text-text-muted">
                        {container.ports.length === 0
                          ? '—'
                          : container.ports.map((port) => formatPort(port)).join(', ')}
                      </td>

                      <td className="whitespace-nowrap px-3 py-1.5 text-[11px] text-text-muted">
                        {created ?? '—'}
                      </td>

                      <td className="px-3 py-1.5">
                        <div className="flex items-center justify-end gap-0.5">
                          {isRunning || isPaused ? (
                            <IconButton
                              icon={Square}
                              label={t('containers.actions.stop')}
                              disabled={isBusy}
                              onClick={() => {
                                runAction({ kind: 'stop', id: container.id })
                              }}
                            />
                          ) : (
                            <IconButton
                              icon={Play}
                              label={t('containers.actions.start')}
                              disabled={isBusy}
                              onClick={() => {
                                runAction({ kind: 'start', id: container.id })
                              }}
                            />
                          )}

                          <IconButton
                            icon={Pause}
                            label={
                              isPaused
                                ? t('containers.actions.unpause')
                                : t('containers.actions.pause')
                            }
                            disabled={isBusy || (!isRunning && !isPaused)}
                            onClick={() => {
                              runAction({ kind: isPaused ? 'unpause' : 'pause', id: container.id })
                            }}
                          />

                          <IconButton
                            icon={RotateCw}
                            label={t('containers.actions.restart')}
                            disabled={isBusy}
                            onClick={() => {
                              runAction({ kind: 'restart', id: container.id })
                            }}
                          />

                          {/* Logs read from a stopped container too — the engine keeps what
                            it wrote, so this is never disabled. */}
                          <IconButton
                            icon={ScrollText}
                            label={t('containers.actions.logs')}
                            active={logsForId === container.id}
                            onClick={() => {
                              setLogsForId(container.id)
                            }}
                          />

                          {/* §9: a destructive control never sits flush against a frequent
                            benign one. The rule is separation, not just a red tint. */}
                          <span aria-hidden="true" className="mx-1 h-4 w-px bg-border-subtle" />

                          <IconButton
                            icon={Trash2}
                            destructive
                            label={t('containers.actions.remove')}
                            disabled={isBusy}
                            onClick={() => void requestRemove(container)}
                          />
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {logsFor !== undefined ? (
        // Keyed on the container so switching rows restarts the stream rather than
        // appending one container's output to another's.
        <LogPanel key={logsFor.id} container={logsFor} onClose={closeLogs} />
      ) : null}
    </div>
  )
}
