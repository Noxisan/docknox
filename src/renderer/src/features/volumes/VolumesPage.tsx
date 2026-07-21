import {
  ArrowDown,
  ArrowUp,
  Boxes,
  Container as ContainerIcon,
  HardDrive,
  RefreshCw,
  Search,
  Trash2,
  TriangleAlert
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { VolumePruneScope, VolumeSummary } from '@shared/types/volume'
import { EmptyState } from '@renderer/components/EmptyState'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { ActionButton } from '@renderer/features/containers/ActionButton'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { useEngineEvents } from '@renderer/hooks/useEngineEvents'
import { formatBytes, formatRelativeTime } from '@renderer/lib/format'
import { useConnectionStore } from '@renderer/store/connection'
import { useDangerStore } from '@renderer/store/danger'
import { useVolumesStore } from '@renderer/store/volumes'

type SortKey = 'name' | 'size' | 'created'
type VolumeFilter = 'all' | 'unused' | 'anonymous'

const VOLUME_ACTIONS = new Set(['create', 'destroy', 'mount', 'unmount'])
const CONTAINER_ACTIONS = new Set(['create', 'destroy', 'start', 'die'])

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
      className={`py-2 pe-3 font-medium uppercase ${align === 'end' ? 'text-end' : 'text-start'} ${
        first ? 'ps-3' : ''
      }`}
    >
      {children}
    </th>
  )
}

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

export function VolumesPage(): ReactNode {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const connectionStatus = useConnectionStore((s) => s.state.status)
  const { items, loading, error, load, clear } = useVolumesStore()
  const present = useDangerStore((s) => s.present)
  const describeError = useDockerErrorMessage()

  const [filter, setFilter] = useState('')
  const [volumeFilter, setVolumeFilter] = useState<VolumeFilter>('all')
  const [sortKey, setSortKey] = useState<SortKey>('size')
  const [ascending, setAscending] = useState(false)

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
        const relevant =
          (event.type === 'volume' && VOLUME_ACTIONS.has(event.action)) ||
          // A container starting or going away changes which volumes count as in use.
          (event.type === 'container' && CONTAINER_ACTIONS.has(event.action))
        if (relevant) scheduleRefresh()
      },
      [scheduleRefresh]
    )
  )

  const counts = useMemo(
    () => ({
      all: items.length,
      unused: items.filter((volume) => !volume.inUse).length,
      anonymous: items.filter((volume) => volume.anonymous && !volume.inUse).length
    }),
    [items]
  )

  const totalBytes = useMemo(
    () => items.reduce((total, volume) => total + (volume.sizeBytes ?? 0), 0),
    [items]
  )

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    const filtered = items.filter((volume) => {
      if (volumeFilter === 'unused' && volume.inUse) return false
      if (volumeFilter === 'anonymous' && (!volume.anonymous || volume.inUse)) return false
      if (needle.length === 0) return true

      return (
        volume.name.toLowerCase().includes(needle) ||
        volume.usedBy.some((container) => container.toLowerCase().includes(needle)) ||
        (volume.compose?.project.toLowerCase().includes(needle) ?? false)
      )
    })

    const direction = ascending ? 1 : -1
    return [...filtered].sort((a, b) => {
      switch (sortKey) {
        case 'name':
          return a.name.localeCompare(b.name, locale) * direction
        case 'size':
          return ((a.sizeBytes ?? 0) - (b.sizeBytes ?? 0)) * direction
        case 'created':
          return (a.createdAtMs - b.createdAtMs) * direction
      }
    })
  }, [items, filter, volumeFilter, sortKey, ascending, locale])

  const toggleSort = (key: SortKey): void => {
    if (key === sortKey) setAscending((value) => !value)
    else {
      setSortKey(key)
      setAscending(key === 'name')
    }
  }

  const requestRemove = (volume: VolumeSummary): void => {
    void (async () => {
      const result = await window.docknox.volumes.requestRemove({ names: [volume.name] })
      if (result.ok) present(result.value)
    })()
  }

  // Anonymous is the safe sweep; unused also takes volumes someone deliberately named,
  // so the two are separate choices and the button says which one it is (§7).
  const pruneScope: VolumePruneScope = volumeFilter === 'unused' ? 'unused' : 'anonymous'
  const pruneCount = pruneScope === 'unused' ? counts.unused : counts.anonymous

  const requestPrune = (): void => {
    void (async () => {
      const result = await window.docknox.volumes.requestPrune({ scope: pruneScope })
      if (result.ok) present(result.value)
    })()
  }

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
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-border-subtle px-6 py-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-base font-medium text-text-primary">{t('nav.volumes')}</h1>
          <p className="text-[11px] text-text-muted">
            {t('volumes.summary', {
              count: items.length,
              size: formatBytes(totalBytes, locale)
            })}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div
            role="tablist"
            aria-label={t('volumes.filterByUsage')}
            className="flex items-center gap-0.5 rounded-lg border border-border-subtle p-0.5"
          >
            <FilterTab
              label={t('volumes.filters.all')}
              count={counts.all}
              selected={volumeFilter === 'all'}
              onSelect={() => {
                setVolumeFilter('all')
              }}
            />
            <FilterTab
              label={t('volumes.filters.unused')}
              count={counts.unused}
              selected={volumeFilter === 'unused'}
              onSelect={() => {
                setVolumeFilter('unused')
              }}
            />
            <FilterTab
              label={t('volumes.filters.anonymous')}
              count={counts.anonymous}
              selected={volumeFilter === 'anonymous'}
              onSelect={() => {
                setVolumeFilter('anonymous')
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
              placeholder={t('volumes.filterPlaceholder')}
              aria-label={t('volumes.filterPlaceholder')}
              className="w-56 rounded-md border border-border-subtle bg-surface-raised py-1.5 pe-2 text-text-primary placeholder:text-text-muted focus:border-accent"
              style={{ paddingInlineStart: '1.75rem' }}
            />
          </div>

          <span aria-hidden="true" className="mx-1 h-5 w-px bg-border-subtle" />

          <button
            type="button"
            onClick={requestPrune}
            disabled={pruneCount === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-border-subtle px-2.5 py-1.5 text-status-error/80 transition-colors hover:border-status-error hover:text-status-error disabled:cursor-not-allowed disabled:border-border-subtle disabled:text-text-muted disabled:opacity-40"
          >
            <Trash2 size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
            {pruneScope === 'unused' ? t('volumes.pruneUnused') : t('volumes.pruneAnonymous')}
            <span className="text-[11px]">{pruneCount}</span>
          </button>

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
            icon={HardDrive}
            title={items.length === 0 ? t('volumes.emptyTitle') : t('volumes.noMatchesTitle')}
            body={items.length === 0 ? t('volumes.emptyBody') : t('volumes.noMatchesBody')}
          />
        ) : (
          <table className="w-full table-fixed border-collapse">
            <colgroup>
              <col />
              <col className="w-[16rem]" />
              <col className="w-[6rem]" />
              <col className="w-[7rem]" />
              <col className="w-[7.5rem]" />
              <col className="w-[5rem]" />
            </colgroup>
            <thead className="sticky top-0 z-10 bg-surface-base text-[11px] tracking-wide text-text-muted">
              <tr className="border-b border-border-subtle">
                <SortHeader label={t('volumes.columns.name')} sortKey="name" first />
                <Th>{t('volumes.columns.usedBy')}</Th>
                <Th>{t('volumes.columns.driver')}</Th>
                <SortHeader label={t('volumes.columns.size')} sortKey="size" />
                <SortHeader label={t('volumes.columns.created')} sortKey="created" />
                <Th align="end">{t('volumes.columns.actions')}</Th>
              </tr>
            </thead>
            <tbody>
              {visible.map((volume) => (
                <tr
                  key={volume.name}
                  className="border-b border-border-subtle transition-colors hover:bg-surface-raised"
                >
                  <td className="py-2 ps-3 pe-3">
                    <div className="flex flex-col gap-0.5">
                      <span
                        className="dk-mono truncate text-[13px] text-text-primary"
                        title={volume.name}
                      >
                        {/* An anonymous volume's name is 64 hex characters that mean nothing
                            to anyone; the short form plus a label is more use than the id. */}
                        {volume.anonymous ? volume.name.slice(0, 12) : volume.name}
                      </span>
                      <div className="flex items-center gap-2 text-[11px] text-text-muted">
                        {volume.anonymous ? (
                          <span className="rounded bg-surface-overlay px-1.5 py-px">
                            {t('volumes.anonymous')}
                          </span>
                        ) : null}
                        {volume.compose !== undefined ? (
                          <span
                            className="inline-flex min-w-0 items-center gap-1 rounded bg-surface-overlay px-1.5 py-px"
                            title={volume.compose.project}
                          >
                            <Boxes size={11} strokeWidth={ICON_STROKE} aria-hidden="true" />
                            <span className="truncate">{volume.compose.project}</span>
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </td>

                  <td className="py-2 pe-3">
                    {volume.inUse ? (
                      <span
                        className="flex items-center gap-1.5 text-[11px] text-status-running"
                        title={volume.usedBy.join('\n')}
                      >
                        <ContainerIcon
                          size={12}
                          strokeWidth={ICON_STROKE}
                          aria-hidden="true"
                          className="shrink-0"
                        />
                        <span className="dk-mono truncate">{volume.usedBy.join(', ')}</span>
                      </span>
                    ) : (
                      <span className="text-[11px] text-text-muted">{t('volumes.unused')}</span>
                    )}
                  </td>

                  <td className="dk-mono py-2 pe-3 text-[11px] text-text-muted">{volume.driver}</td>

                  <td className="dk-mono whitespace-nowrap py-2 pe-3 text-[12px] text-text-muted">
                    {/* Unknown is not zero: the engine only computes this on demand. */}
                    {volume.sizeBytes === undefined ? '—' : formatBytes(volume.sizeBytes, locale)}
                  </td>

                  <td className="whitespace-nowrap py-2 pe-3 text-[11px] text-text-muted">
                    {formatRelativeTime(volume.createdAtMs, locale) ?? '—'}
                  </td>

                  <td className="py-2 pe-3">
                    <div className="flex items-center justify-end">
                      <ActionButton
                        icon={Trash2}
                        tone="destructive"
                        label={t('volumes.actions.remove')}
                        onClick={() => {
                          requestRemove(volume)
                        }}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
