import { Container as ContainerIcon } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ContainerAction, ContainerState, ContainerSummary } from '@shared/types/container'
import type { ContainerStats } from '@shared/types/stream'
import { DataTable, SortHeader, Th } from '@renderer/components/DataTable'
import { EmptyState } from '@renderer/components/EmptyState'
import { PageHeader } from '@renderer/components/PageHeader'
import { ErrorBanner } from '@renderer/components/ErrorBanner'
import {
  FilterTabs,
  PruneButton,
  RefreshButton,
  SearchInput
} from '@renderer/components/PageToolbar'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { useEngineEvents } from '@renderer/hooks/useEngineEvents'
import { useTableSort } from '@renderer/hooks/useTableSort'
import { useConnectionStore } from '@renderer/store/connection'
import { useContainersStore } from '@renderer/store/containers'
import { useDangerStore } from '@renderer/store/danger'
import { useContainerPanelStore } from '@renderer/store/container-panel'
import { useContainerStatsStore } from '@renderer/store/container-stats'
import { ContainerRow } from './ContainerRow'
import { DetailPanel } from './DetailPanel'
import { ExecPanel } from './ExecPanel'
import { StatsPanel } from './StatsPanel'
import { LogPanel } from './LogPanel'
import { DEFAULT_ASCENDING, sortContainers } from './sort'

type StateFilter = 'all' | 'live' | 'stopped'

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

/** A stable empty map, so a non-load sort never re-runs just because its samples reference changed. */
const EMPTY_SAMPLES: ReadonlyMap<string, ContainerStats> = new Map()

export function ContainersPage(): ReactNode {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const connectionStatus = useConnectionStore((s) => s.state.status)
  // The transport of the connected engine, so a published port can resolve to a host the
  // browser can actually reach (local socket → localhost, remote → the remote host).
  const transport = useConnectionStore((s) =>
    s.state.status === 'connected' ? s.state.context.transport : undefined
  )
  const { items, loading, error, busy, load, act, clear } = useContainersStore()
  const present = useDangerStore((s) => s.present)
  const describeError = useDockerErrorMessage()

  const [filter, setFilter] = useState('')
  const [stateFilter, setStateFilter] = useState<StateFilter>('all')
  const { sortKey, ascending, toggle: toggleSort } = useTableSort(DEFAULT_ASCENDING, 'state')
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

  // Only running containers report anything, so only they are watched. The set is derived
  // as a stable string so a re-render with the same containers does not churn streams.
  const samples = useContainerStatsStore((s) => s.samples)
  const trackStats = useContainerStatsStore((s) => s.track)
  const clearStats = useContainerStatsStore((s) => s.clear)
  const runningIds = useMemo(
    () =>
      items
        .filter((container) => container.state === 'running')
        .map((container) => container.id)
        .join(','),
    [items]
  )

  useEffect(() => {
    trackStats(runningIds.length === 0 ? [] : runningIds.split(','))
  }, [runningIds, trackStats])

  // Nothing should keep sampling once the list is off screen.
  useEffect(
    () => () => {
      clearStats()
    },
    [clearStats]
  )

  // Only the load column reads live samples. Feeding them into the sort only then keeps the
  // list calm the rest of the time (§9): the order is stable across samples, so rows update
  // in place instead of re-sorting once a second under an order that never uses the values.
  const samplesForSort = sortKey === 'load' ? samples : EMPTY_SAMPLES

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

    return sortContainers(filtered, { sortKey, ascending, locale, samples: samplesForSort })
  }, [items, filter, stateFilter, sortKey, ascending, locale, samplesForSort])

  // Derived rather than stored, so a container that is removed on the engine takes its log
  // panel with it instead of leaving a view onto something that no longer exists.
  const logsFor = useMemo(
    () => (logsForId === undefined ? undefined : items.find((c) => c.id === logsForId)),
    [items, logsForId]
  )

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

  const requestPrune = (): void => {
    void (async () => {
      const result = await window.docknox.containers.requestPrune()
      if (result.ok) present(result.value)
    })()
  }

  const runAction = useCallback(
    (action: ContainerAction): void => {
      void act(action)
    },
    [act]
  )

  return (
    <div className="flex h-full overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <PageHeader
          icon={ContainerIcon}
          title={t('nav.containers')}
          summary={t('containers.runningSummary', { running: liveCount, total: items.length })}
          filters={
            <FilterTabs
              label={t('containers.filterByState')}
              value={stateFilter}
              onChange={setStateFilter}
              options={[
                { value: 'all', label: t('containers.filters.all'), count: items.length },
                { value: 'live', label: t('containers.filters.live'), count: liveCount },
                {
                  value: 'stopped',
                  label: t('containers.filters.stopped'),
                  count: items.length - liveCount
                }
              ]}
            />
          }
          search={
            <SearchInput
              value={filter}
              onChange={setFilter}
              placeholder={t('containers.filterPlaceholder')}
            />
          }
          actions={
            <>
              <PruneButton
                label={t('containers.prune')}
                count={items.length - liveCount}
                onClick={requestPrune}
              />
              <RefreshButton onClick={() => void load()} busy={loading} />
            </>
          }
        />

        {error !== undefined ? <ErrorBanner message={describeError(error)} /> : null}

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
            <DataTable
              columns={['w-[7.5rem]', '', 'w-[18%]', 'w-[9.5rem]', 'w-[6.5rem]', 'w-[11.5rem]']}
              head={
                <>
                  <SortHeader
                    first
                    label={t('containers.columns.status')}
                    active={sortKey === 'state'}
                    ascending={ascending}
                    onToggle={() => {
                      toggleSort('state')
                    }}
                  />
                  <SortHeader
                    label={t('containers.columns.name')}
                    active={sortKey === 'name'}
                    ascending={ascending}
                    onToggle={() => {
                      toggleSort('name')
                    }}
                  />
                  <Th>{t('containers.columns.image')}</Th>
                  <Th>{t('containers.columns.ports')}</Th>
                  <SortHeader
                    label={t('containers.columns.load')}
                    active={sortKey === 'load'}
                    ascending={ascending}
                    onToggle={() => {
                      toggleSort('load')
                    }}
                  />
                  <SortHeader
                    label={t('containers.columns.created')}
                    active={sortKey === 'created'}
                    ascending={ascending}
                    onToggle={() => {
                      toggleSort('created')
                    }}
                  />
                  <Th align="end">{t('containers.columns.actions')}</Th>
                </>
              }
            >
              {visible.map((container) => (
                <ContainerRow
                  key={container.id}
                  container={container}
                  locale={locale}
                  busy={busy.has(container.id)}
                  stats={samples.get(container.id)}
                  transport={transport}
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
            </DataTable>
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
            running={logsFor.state === 'running'}
            onClose={closePanel}
          />
        ) : panelView === 'exec' ? (
          <ExecPanel
            key={`exec-${logsFor.id}`}
            containerId={logsFor.id}
            containerName={logsFor.name}
            running={logsFor.state === 'running'}
            onClose={closePanel}
          />
        ) : panelView === 'stats' ? (
          <StatsPanel
            key={`stats-${logsFor.id}`}
            containerId={logsFor.id}
            containerName={logsFor.name}
            running={logsFor.state === 'running'}
            onClose={closePanel}
          />
        ) : (
          <DetailPanel
            key={`details-${logsFor.id}`}
            containerId={logsFor.id}
            containerName={logsFor.name}
            running={logsFor.state === 'running'}
            onClose={closePanel}
          />
        )
      ) : null}
    </div>
  )
}
