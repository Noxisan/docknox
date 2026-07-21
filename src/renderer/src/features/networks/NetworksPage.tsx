import {
  Boxes,
  Container as ContainerIcon,
  Lock,
  Network as NetworkIcon,
  Trash2
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { NetworkSummary } from '@shared/types/network'
import { DataTable, SortHeader, Th } from '@renderer/components/DataTable'
import { EmptyState } from '@renderer/components/EmptyState'
import { ErrorBanner } from '@renderer/components/ErrorBanner'
import {
  FilterTabs,
  PruneButton,
  RefreshButton,
  SearchInput,
  ToolbarDivider
} from '@renderer/components/PageToolbar'
import { ICON_STROKE } from '@renderer/components/resource-icons'
import { ActionButton } from '@renderer/features/containers/ActionButton'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { useEngineEvents } from '@renderer/hooks/useEngineEvents'
import { formatRelativeTime } from '@renderer/lib/format'
import { useConnectionStore } from '@renderer/store/connection'
import { useDangerStore } from '@renderer/store/danger'
import { useNetworksStore } from '@renderer/store/networks'

type SortKey = 'name' | 'driver' | 'created'
type NetworkFilter = 'all' | 'custom' | 'unused'

const NETWORK_ACTIONS = new Set(['create', 'destroy', 'connect', 'disconnect'])
const CONTAINER_ACTIONS = new Set(['create', 'destroy', 'start', 'die'])

export function NetworksPage(): ReactNode {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const connectionStatus = useConnectionStore((s) => s.state.status)
  const { items, loading, error, load, clear } = useNetworksStore()
  const present = useDangerStore((s) => s.present)
  const describeError = useDockerErrorMessage()

  const [filter, setFilter] = useState('')
  const [networkFilter, setNetworkFilter] = useState<NetworkFilter>('all')
  const [sortKey, setSortKey] = useState<SortKey>('name')
  const [ascending, setAscending] = useState(true)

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
          (event.type === 'network' && NETWORK_ACTIONS.has(event.action)) ||
          (event.type === 'container' && CONTAINER_ACTIONS.has(event.action))
        if (relevant) scheduleRefresh()
      },
      [scheduleRefresh]
    )
  )

  const counts = useMemo(
    () => ({
      all: items.length,
      custom: items.filter((network) => !network.predefined).length,
      unused: items.filter((network) => !network.predefined && !network.inUse).length
    }),
    [items]
  )

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    const filtered = items.filter((network) => {
      if (networkFilter === 'custom' && network.predefined) return false
      if (networkFilter === 'unused' && (network.predefined || network.inUse)) return false
      if (needle.length === 0) return true

      return (
        network.name.toLowerCase().includes(needle) ||
        network.driver.toLowerCase().includes(needle) ||
        network.attached.some((container) => container.toLowerCase().includes(needle)) ||
        (network.compose?.toLowerCase().includes(needle) ?? false)
      )
    })

    const direction = ascending ? 1 : -1
    return [...filtered].sort((a, b) => {
      switch (sortKey) {
        case 'name':
          return a.name.localeCompare(b.name, locale) * direction
        case 'driver':
          return (
            (a.driver.localeCompare(b.driver, locale) || a.name.localeCompare(b.name)) * direction
          )
        case 'created':
          return (a.createdAtMs - b.createdAtMs) * direction
      }
    })
  }, [items, filter, networkFilter, sortKey, ascending, locale])

  const toggleSort = (key: SortKey): void => {
    if (key === sortKey) setAscending((value) => !value)
    else {
      setSortKey(key)
      setAscending(key !== 'created')
    }
  }

  const requestRemove = (network: NetworkSummary): void => {
    void (async () => {
      const result = await window.docknox.networks.requestRemove({ ids: [network.id] })
      if (result.ok) present(result.value)
    })()
  }

  const requestPrune = (): void => {
    void (async () => {
      const result = await window.docknox.networks.requestPrune()
      if (result.ok) present(result.value)
    })()
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-border-subtle px-6 py-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-base font-medium text-text-primary">{t('nav.networks')}</h1>
          <p className="text-[11px] text-text-muted">
            {t('networks.summary', { count: items.length, custom: counts.custom })}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <FilterTabs
            label={t('networks.filterByKind')}
            value={networkFilter}
            onChange={setNetworkFilter}
            options={[
              { value: 'all', label: t('networks.filters.all'), count: counts.all },
              { value: 'custom', label: t('networks.filters.custom'), count: counts.custom },
              { value: 'unused', label: t('networks.filters.unused'), count: counts.unused }
            ]}
          />

          <SearchInput
            value={filter}
            onChange={setFilter}
            placeholder={t('networks.filterPlaceholder')}
          />

          <ToolbarDivider />

          <PruneButton label={t('networks.prune')} count={counts.unused} onClick={requestPrune} />

          <RefreshButton onClick={() => void load()} busy={loading} />
        </div>
      </header>

      {error !== undefined ? <ErrorBanner message={describeError(error)} /> : null}

      <div className="flex-1 overflow-auto">
        {visible.length === 0 ? (
          <EmptyState
            icon={NetworkIcon}
            title={items.length === 0 ? t('networks.emptyTitle') : t('networks.noMatchesTitle')}
            body={items.length === 0 ? t('networks.emptyBody') : t('networks.noMatchesBody')}
          />
        ) : (
          <DataTable
            columns={['', 'w-[15rem]', 'w-[7rem]', 'w-[11rem]', 'w-[7.5rem]', 'w-[5rem]']}
            head={
              <>
                <SortHeader
                  first
                  label={t('networks.columns.name')}
                  active={sortKey === 'name'}
                  ascending={ascending}
                  onToggle={() => {
                    toggleSort('name')
                  }}
                />
                <Th>{t('networks.columns.attached')}</Th>
                <SortHeader
                  label={t('networks.columns.driver')}
                  active={sortKey === 'driver'}
                  ascending={ascending}
                  onToggle={() => {
                    toggleSort('driver')
                  }}
                />
                <Th>{t('networks.columns.subnet')}</Th>
                <SortHeader
                  label={t('networks.columns.created')}
                  active={sortKey === 'created'}
                  ascending={ascending}
                  onToggle={() => {
                    toggleSort('created')
                  }}
                />
                <Th align="end">{t('networks.columns.actions')}</Th>
              </>
            }
          >
            {visible.map((network) => (
              <tr
                key={network.id}
                className="border-b border-border-subtle transition-colors hover:bg-surface-raised"
              >
                <td className="py-2 ps-3 pe-3">
                  <div className="flex flex-col gap-0.5">
                    <span
                      className="dk-mono truncate text-[13px] text-text-primary"
                      title={network.name}
                    >
                      {network.name}
                    </span>
                    <div className="flex items-center gap-2 text-[11px] text-text-muted">
                      {network.predefined ? (
                        <span className="rounded bg-surface-overlay px-1.5 py-px">
                          {t('networks.builtIn')}
                        </span>
                      ) : null}
                      {network.internal ? (
                        <span
                          className="inline-flex items-center gap-1 rounded bg-surface-overlay px-1.5 py-px"
                          title={t('networks.internalHint')}
                        >
                          <Lock size={10} strokeWidth={ICON_STROKE} aria-hidden="true" />
                          {t('networks.internal')}
                        </span>
                      ) : null}
                      {network.compose !== undefined ? (
                        <span
                          className="inline-flex min-w-0 items-center gap-1 rounded bg-surface-overlay px-1.5 py-px"
                          title={network.compose}
                        >
                          <Boxes size={11} strokeWidth={ICON_STROKE} aria-hidden="true" />
                          <span className="truncate">{network.compose}</span>
                        </span>
                      ) : null}
                    </div>
                  </div>
                </td>

                <td className="py-2 pe-3">
                  {network.inUse ? (
                    <span
                      className="flex items-center gap-1.5 text-[11px] text-status-running"
                      title={network.attached.join('\n')}
                    >
                      <ContainerIcon
                        size={12}
                        strokeWidth={ICON_STROKE}
                        aria-hidden="true"
                        className="shrink-0"
                      />
                      <span className="dk-mono truncate">{network.attached.join(', ')}</span>
                    </span>
                  ) : (
                    <span className="text-[11px] text-text-muted">
                      {t('networks.noneAttached')}
                    </span>
                  )}
                </td>

                <td className="dk-mono py-2 pe-3 text-[11px] text-text-muted">{network.driver}</td>

                <td className="dk-mono py-2 pe-3 text-[11px] text-text-muted">
                  {network.subnets.length === 0 ? (
                    '—'
                  ) : (
                    <span
                      className="truncate"
                      title={network.subnets
                        .map(
                          (s) => `${s.subnet}${s.gateway === undefined ? '' : ` → ${s.gateway}`}`
                        )
                        .join('\n')}
                    >
                      {network.subnets[0]?.subnet}
                      {network.subnets.length > 1 ? ` +${String(network.subnets.length - 1)}` : ''}
                    </span>
                  )}
                </td>

                <td className="whitespace-nowrap py-2 pe-3 text-[11px] text-text-muted">
                  {formatRelativeTime(network.createdAtMs, locale) ?? '—'}
                </td>

                <td className="py-2 pe-3">
                  <div className="flex items-center justify-end">
                    {/* The engine's own networks cannot be removed, so the action is
                          disabled rather than offered and then refused. */}
                    <ActionButton
                      icon={Trash2}
                      tone="destructive"
                      label={
                        network.predefined
                          ? t('networks.actions.builtInHint')
                          : t('networks.actions.remove')
                      }
                      disabled={network.predefined}
                      onClick={() => {
                        requestRemove(network)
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
