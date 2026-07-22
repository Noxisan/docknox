import { Boxes, Container as ContainerIcon, HardDrive, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { VolumePruneScope, VolumeSummary } from '@shared/types/volume'
import { DataTable, SortHeader, Th } from '@renderer/components/DataTable'
import { EmptyState } from '@renderer/components/EmptyState'
import { PageHeader } from '@renderer/components/PageHeader'
import { ErrorBanner } from '@renderer/components/ErrorBanner'
import {
  FilterTabs,
  PruneButton,
  RefreshButton,
  SearchInput,
  ToolbarButton
} from '@renderer/components/PageToolbar'
import { CopyButton } from '@renderer/components/CopyButton'
import { CreateVolumeDialog } from './CreateVolumeDialog'
import { ICON_STROKE } from '@renderer/components/resource-icons'
import { ActionButton } from '@renderer/features/containers/ActionButton'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { useEngineEvents } from '@renderer/hooks/useEngineEvents'
import { useTableSort } from '@renderer/hooks/useTableSort'
import { formatBytes, formatRelativeTime } from '@renderer/lib/format'
import { useConnectionStore } from '@renderer/store/connection'
import { useDangerStore } from '@renderer/store/danger'
import { useVolumesStore } from '@renderer/store/volumes'
import { DEFAULT_ASCENDING, sortVolumes } from './sort'

type VolumeFilter = 'all' | 'unused' | 'anonymous'

const VOLUME_ACTIONS = new Set(['create', 'destroy', 'mount', 'unmount'])
const CONTAINER_ACTIONS = new Set(['create', 'destroy', 'start', 'die'])

export function VolumesPage(): ReactNode {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const connectionStatus = useConnectionStore((s) => s.state.status)
  const { items, loading, error, load, clear } = useVolumesStore()
  const present = useDangerStore((s) => s.present)
  const describeError = useDockerErrorMessage()

  const [filter, setFilter] = useState('')
  const [volumeFilter, setVolumeFilter] = useState<VolumeFilter>('all')
  const [createOpen, setCreateOpen] = useState(false)
  const { sortKey, ascending, toggle: toggleSort } = useTableSort(DEFAULT_ASCENDING, 'size')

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

    return sortVolumes(filtered, { sortKey, ascending, locale })
  }, [items, filter, volumeFilter, sortKey, ascending, locale])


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

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <PageHeader
        icon={HardDrive}
        title={t('nav.volumes')}
        summary={t('volumes.summary', {
          count: items.length,
          size: formatBytes(totalBytes, locale)
        })}
        filters={
          <FilterTabs
            label={t('volumes.filterByUsage')}
            value={volumeFilter}
            onChange={setVolumeFilter}
            options={[
              { value: 'all', label: t('volumes.filters.all'), count: counts.all },
              { value: 'unused', label: t('volumes.filters.unused'), count: counts.unused },
              { value: 'anonymous', label: t('volumes.filters.anonymous'), count: counts.anonymous }
            ]}
          />
        }
        search={
          <SearchInput
            value={filter}
            onChange={setFilter}
            placeholder={t('volumes.filterPlaceholder')}
          />
        }
        actions={
          <>
            <ToolbarButton
              icon={Plus}
              label={t('volumes.create.action')}
              onClick={() => {
                setCreateOpen(true)
              }}
            />
            <PruneButton
              label={
                pruneScope === 'unused' ? t('volumes.pruneUnused') : t('volumes.pruneAnonymous')
              }
              count={pruneCount}
              onClick={requestPrune}
            />
            <RefreshButton onClick={() => void load()} busy={loading} />
          </>
        }
      />

      <CreateVolumeDialog
        open={createOpen}
        onClose={() => {
          setCreateOpen(false)
        }}
        onCreated={() => void load()}
      />

      {error !== undefined ? <ErrorBanner message={describeError(error)} /> : null}

      <div className="flex-1 overflow-auto">
        {visible.length === 0 ? (
          <EmptyState
            icon={HardDrive}
            title={items.length === 0 ? t('volumes.emptyTitle') : t('volumes.noMatchesTitle')}
            body={items.length === 0 ? t('volumes.emptyBody') : t('volumes.noMatchesBody')}
          />
        ) : (
          <DataTable
            columns={['', 'w-[16rem]', 'w-[6rem]', 'w-[7rem]', 'w-[7.5rem]', 'w-[5rem]']}
            head={
              <>
                <SortHeader
                  first
                  label={t('volumes.columns.name')}
                  active={sortKey === 'name'}
                  ascending={ascending}
                  onToggle={() => {
                    toggleSort('name')
                  }}
                />
                <Th>{t('volumes.columns.usedBy')}</Th>
                <Th>{t('volumes.columns.driver')}</Th>
                <SortHeader
                  label={t('volumes.columns.size')}
                  active={sortKey === 'size'}
                  ascending={ascending}
                  onToggle={() => {
                    toggleSort('size')
                  }}
                />
                <SortHeader
                  label={t('volumes.columns.created')}
                  active={sortKey === 'created'}
                  ascending={ascending}
                  onToggle={() => {
                    toggleSort('created')
                  }}
                />
                <Th align="end">{t('volumes.columns.actions')}</Th>
              </>
            }
          >
            {visible.map((volume) => (
              <tr
                key={volume.name}
                className="group border-b border-border-subtle transition-colors hover:bg-surface-raised"
              >
                <td className="py-2 ps-3 pe-3">
                  <div className="flex flex-col gap-0.5">
                    <span className="flex min-w-0 items-center gap-1">
                      <span
                        className="dk-mono truncate text-[13px] text-text-primary"
                        title={volume.name}
                      >
                        {/* An anonymous volume's name is 64 hex characters that mean nothing
                            to anyone; the short form plus a label is more use than the id. */}
                        {volume.anonymous ? volume.name.slice(0, 12) : volume.name}
                      </span>
                      {/* Anonymous volumes hide most of their name, so copying the full one
                          is the only way to get it; revealed on hover to keep the list calm. */}
                      <span className="opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                        <CopyButton value={volume.name} label={t('common.copyName')} />
                      </span>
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
          </DataTable>
        )}
      </div>
    </div>
  )
}
