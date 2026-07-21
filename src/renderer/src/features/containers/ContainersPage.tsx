import {
  ArrowDown,
  ArrowUp,
  Container as ContainerIcon,
  RefreshCw,
  Search,
  TriangleAlert
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ContainerAction, ContainerState, ContainerSummary } from '@shared/types/container'
import { EmptyState } from '@renderer/components/EmptyState'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { useEngineEvents } from '@renderer/hooks/useEngineEvents'
import { useConnectionStore } from '@renderer/store/connection'
import { useContainersStore } from '@renderer/store/containers'
import { useDangerStore } from '@renderer/store/danger'
import { useContainerPanelStore } from '@renderer/store/container-panel'
import { ContainerRow } from './ContainerRow'
import { DetailPanel } from './DetailPanel'
import { ExecPanel } from './ExecPanel'
import { StatsPanel } from './StatsPanel'
import { LogPanel } from './LogPanel'

type SortKey = 'name' | 'state' | 'created'
type StateFilter = 'all' | 'live' | 'stopped'

/** Running first, then anything transitional, then the inert states. */
const STATE_ORDER: Record<ContainerState, number> = {
  running: 0,
  restarting: 1,
  removing: 2,
  paused: 3,
  created: 4,
  exited: 5,
  dead: 6
}

/** "Live" is anything with a container process the engine is still holding, paused included. */
const LIVE_STATES: ReadonlySet<ContainerState> = new Set<ContainerState>([
  'running',
  'paused',
  'restarting',
  'removing'
])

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

function FilterTab({
  label,
  count,
  selected,
  onSelect
}: {
  label: string
  count: number
  selected: boolean
  onSelect: () => void
}): ReactNode {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onSelect}
      className={`rounded-md px-2.5 py-1 transition-colors ${
        selected
          ? 'bg-surface-overlay text-text-primary'
          : 'text-text-muted hover:text-text-primary'
      }`}
    >
      {label}
      <span className={`ms-1.5 text-[11px] ${selected ? 'text-accent' : 'text-text-muted'}`}>
        {count}
      </span>
    </button>
  )
}

/**
 * A column header. The first column carries the same transparent 2px edge the rows use for
 * their selection marker, so header and body stay on one grid.
 */
function Th({
  children,
  align = 'start',
  first = false,
  sortState
}: {
  children: ReactNode
  align?: 'start' | 'end'
  first?: boolean
  sortState?: 'ascending' | 'descending' | 'none'
}): ReactNode {
  return (
    <th
      scope="col"
      aria-sort={sortState}
      // `uppercase` sits here rather than on the thead so a sortable header, whose label
      // lives inside a button, is cased like the plain ones.
      className={`py-2 pe-3 font-medium uppercase ${align === 'end' ? 'text-end' : 'text-start'} ${
        first ? 'border-s-2 border-s-transparent ps-3' : ''
      }`}
    >
      {children}
    </th>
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
  const [stateFilter, setStateFilter] = useState<StateFilter>('all')
  const [sortKey, setSortKey] = useState<SortKey>('state')
  const [ascending, setAscending] = useState(true)
  // The compose page opens this panel too, so the target lives in a store rather than here.
  const panelTarget = useContainerPanelStore((s) => s.target)
  const panelView = useContainerPanelStore((s) => s.view)
  const openPanel = useContainerPanelStore((s) => s.open)
  const closePanel = useContainerPanelStore((s) => s.close)
  const logsForId = panelTarget?.id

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

  const liveCount = useMemo(() => items.filter((c) => LIVE_STATES.has(c.state)).length, [items])

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    const filtered = items.filter((container) => {
      const live = LIVE_STATES.has(container.state)
      if (stateFilter === 'live' && !live) return false
      if (stateFilter === 'stopped' && live) return false
      if (needle.length === 0) return true

      return (
        container.name.toLowerCase().includes(needle) ||
        container.image.toLowerCase().includes(needle) ||
        container.shortId.includes(needle) ||
        (container.compose?.project.toLowerCase().includes(needle) ?? false)
      )
    })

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
  }, [items, filter, stateFilter, sortKey, ascending, locale])

  // Derived rather than stored, so a container that is removed on the engine takes its log
  // panel with it instead of leaving a view onto something that no longer exists.
  const logsFor = useMemo(
    () => (logsForId === undefined ? undefined : items.find((c) => c.id === logsForId)),
    [items, logsForId]
  )

  const toggleSort = (key: SortKey): void => {
    if (key === sortKey) setAscending((value) => !value)
    else {
      setSortKey(key)
      setAscending(true)
    }
  }

  const requestRemove = (container: ContainerSummary): void => {
    void (async () => {
      const result = await window.docknox.containers.requestRemove({
        ids: [container.id],
        // A running container needs force; the plan says so, and the user still confirms.
        force: container.state === 'running' || container.state === 'paused',
        removeVolumes: false
      })
      if (result.ok) present(result.value)
    })()
  }

  const runAction = useCallback(
    (action: ContainerAction): void => {
      void act(action)
    },
    [act]
  )

  const SortHeader = ({
    label,
    sortKey: key,
    first = false
  }: {
    label: string
    sortKey: SortKey
    first?: boolean
  }): ReactNode => (
    <Th
      first={first}
      sortState={sortKey === key ? (ascending ? 'ascending' : 'descending') : 'none'}
    >
      <button
        type="button"
        onClick={() => {
          toggleSort(key)
        }}
        // Preflight resets `text-transform` on buttons, so the casing the header sets has
        // to be restated here or sortable columns would read differently from fixed ones.
        className={`inline-flex items-center gap-1 uppercase transition-colors hover:text-text-primary ${
          sortKey === key ? 'text-text-primary' : ''
        }`}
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
    </Th>
  )

  return (
    <div className="flex h-full overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-border-subtle px-6 py-3">
          <div className="flex items-baseline gap-3">
            <h1 className="text-base font-medium text-text-primary">{t('nav.containers')}</h1>
            <p className="text-[11px] text-text-muted">
              {t('containers.runningSummary', { running: liveCount, total: items.length })}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div
              role="tablist"
              aria-label={t('containers.filterByState')}
              className="flex items-center gap-0.5 rounded-lg border border-border-subtle p-0.5"
            >
              <FilterTab
                label={t('containers.filters.all')}
                count={items.length}
                selected={stateFilter === 'all'}
                onSelect={() => {
                  setStateFilter('all')
                }}
              />
              <FilterTab
                label={t('containers.filters.live')}
                count={liveCount}
                selected={stateFilter === 'live'}
                onSelect={() => {
                  setStateFilter('live')
                }}
              />
              <FilterTab
                label={t('containers.filters.stopped')}
                count={items.length - liveCount}
                selected={stateFilter === 'stopped'}
                onSelect={() => {
                  setStateFilter('stopped')
                }}
              />
            </div>

            <div className="relative">
              <Search
                size={14}
                strokeWidth={ICON_STROKE}
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-text-muted"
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
            // Fixed column widths: a live status change or a new port must never re-measure
            // the table and shift rows under the pointer (§9).
            // A side panel takes roughly a third of the window, and fixed columns squeezed
            // below their content overlap rather than shrink. The floor keeps the row
            // readable and lets the list scroll under the panel instead.
            <table className="w-full min-w-[52rem] table-fixed border-collapse">
              {/* Name is the column people scan, so it takes what is left; everything else
                  is held to the width its content actually needs. */}
              <colgroup>
                <col className="w-[7.5rem]" />
                <col />
                <col className="w-[18%]" />
                <col className="w-[9.5rem]" />
                <col className="w-[6.5rem]" />
                <col className="w-[11.5rem]" />
              </colgroup>
              <thead className="sticky top-0 z-10 bg-surface-base text-[11px] tracking-wide text-text-muted">
                <tr className="border-b border-border-subtle">
                  <SortHeader label={t('containers.columns.status')} sortKey="state" first />
                  <SortHeader label={t('containers.columns.name')} sortKey="name" />
                  <Th>{t('containers.columns.image')}</Th>
                  <Th>{t('containers.columns.ports')}</Th>
                  <SortHeader label={t('containers.columns.created')} sortKey="created" />
                  <Th align="end">{t('containers.columns.actions')}</Th>
                </tr>
              </thead>
              <tbody>
                {visible.map((container) => (
                  <ContainerRow
                    key={container.id}
                    container={container}
                    locale={locale}
                    busy={busy.has(container.id)}
                    selected={logsForId === container.id}
                    onAct={runAction}
                    onShowLogs={(id) => {
                      openPanel({ id, name: container.name }, 'logs')
                    }}
                    onShowDetails={(id) => {
                      openPanel({ id, name: container.name }, 'details')
                    }}
                    onRemove={requestRemove}
                  />
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {logsFor !== undefined ? (
        // Keyed on the container so switching rows restarts the stream rather than
        // appending one container's output to another's.
        panelView === 'logs' ? (
          <LogPanel
            key={`logs-${logsFor.id}`}
            containerId={logsFor.id}
            containerName={logsFor.name}
            onClose={closePanel}
          />
        ) : panelView === 'exec' ? (
          <ExecPanel
            key={`exec-${logsFor.id}`}
            containerId={logsFor.id}
            containerName={logsFor.name}
            onClose={closePanel}
          />
        ) : panelView === 'stats' ? (
          <StatsPanel
            key={`stats-${logsFor.id}`}
            containerId={logsFor.id}
            containerName={logsFor.name}
            onClose={closePanel}
          />
        ) : (
          <DetailPanel
            key={`details-${logsFor.id}`}
            containerId={logsFor.id}
            containerName={logsFor.name}
            onClose={closePanel}
          />
        )
      ) : null}
    </div>
  )
}
