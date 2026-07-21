import {
  ArrowDown,
  ArrowUp,
  Download,
  Layers,
  RefreshCw,
  Search,
  Trash2,
  TriangleAlert
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ImagePruneScope, ImageSummary } from '@shared/types/image'
import { EmptyState } from '@renderer/components/EmptyState'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { useEngineEvents } from '@renderer/hooks/useEngineEvents'
import { formatBytes } from '@renderer/lib/format'
import { useConnectionStore } from '@renderer/store/connection'
import { useDangerStore } from '@renderer/store/danger'
import { useImagesStore } from '@renderer/store/images'
import { ImageRow } from './ImageRow'
import { PullDialog } from './PullDialog'

type SortKey = 'name' | 'size' | 'created'
type ImageFilter = 'all' | 'unused' | 'dangling'

/** Image events that change the list, plus the container events that change usage counts. */
const IMAGE_ACTIONS = new Set(['pull', 'delete', 'untag', 'tag', 'import', 'load'])
const CONTAINER_ACTIONS = new Set(['create', 'destroy'])

function primaryName(image: ImageSummary): string {
  const first = image.tags[0]
  return first === undefined ? image.shortId : `${first.repository}:${first.tag}`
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

export function ImagesPage(): ReactNode {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const connectionStatus = useConnectionStore((s) => s.state.status)
  const { items, loading, error, load, clear } = useImagesStore()
  const present = useDangerStore((s) => s.present)
  const describeError = useDockerErrorMessage()

  const [filter, setFilter] = useState('')
  const [imageFilter, setImageFilter] = useState<ImageFilter>('all')
  const [sortKey, setSortKey] = useState<SortKey>('size')
  const [ascending, setAscending] = useState(false)
  const [pullOpen, setPullOpen] = useState(false)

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
          (event.type === 'image' && IMAGE_ACTIONS.has(event.action)) ||
          // A container appearing or going away changes which images count as unused.
          (event.type === 'container' && CONTAINER_ACTIONS.has(event.action))
        if (relevant) scheduleRefresh()
      },
      [scheduleRefresh]
    )
  )

  const counts = useMemo(
    () => ({
      all: items.length,
      unused: items.filter((image) => image.unused).length,
      dangling: items.filter((image) => image.dangling).length
    }),
    [items]
  )

  const totalBytes = useMemo(
    () => items.reduce((total, image) => total + image.sizeBytes, 0),
    [items]
  )

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    const filtered = items.filter((image) => {
      if (imageFilter === 'unused' && !image.unused) return false
      if (imageFilter === 'dangling' && !image.dangling) return false
      if (needle.length === 0) return true

      return (
        image.shortId.includes(needle) ||
        image.tags.some(
          (tag) =>
            tag.repository.toLowerCase().includes(needle) || tag.tag.toLowerCase().includes(needle)
        )
      )
    })

    const direction = ascending ? 1 : -1
    return [...filtered].sort((a, b) => {
      switch (sortKey) {
        case 'name':
          return primaryName(a).localeCompare(primaryName(b), locale) * direction
        case 'size':
          return (a.sizeBytes - b.sizeBytes) * direction
        case 'created':
          return (a.createdAtMs - b.createdAtMs) * direction
      }
    })
  }, [items, filter, imageFilter, sortKey, ascending, locale])

  const toggleSort = (key: SortKey): void => {
    if (key === sortKey) setAscending((value) => !value)
    else {
      setSortKey(key)
      // Sizes and dates are most useful largest/newest first; names read A→Z.
      setAscending(key === 'name')
    }
  }

  const requestRemove = (image: ImageSummary): void => {
    void (async () => {
      const result = await window.docknox.images.requestRemove({
        ids: [image.id],
        // Never forced from a row: an image a container still uses must fail and say so,
        // rather than quietly tearing the ground out from under a running container (§7).
        force: false
      })
      if (result.ok) present(result.value)
    })()
  }

  // The prune scope follows the tab in view, and the button says which one it is — a
  // "prune" that silently means something different per screen would be exactly the kind
  // of surprise §7 exists to prevent.
  const pruneScope: ImagePruneScope = imageFilter === 'unused' ? 'unused' : 'dangling'
  const pruneCount = pruneScope === 'unused' ? counts.unused : counts.dangling

  const requestPrune = (): void => {
    void (async () => {
      const result = await window.docknox.images.requestPrune({ scope: pruneScope })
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
          <h1 className="text-base font-medium text-text-primary">{t('nav.images')}</h1>
          {/* Layers shared between images are counted once per image, so this total reads
              high against `docker system df`; the tooltip says so rather than pretending. */}
          <p className="text-[11px] text-text-muted" title={t('images.sizeNote')}>
            {t('images.summary', { count: items.length, size: formatBytes(totalBytes, locale) })}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div
            role="tablist"
            aria-label={t('images.filterByUsage')}
            className="flex items-center gap-0.5 rounded-lg border border-border-subtle p-0.5"
          >
            <FilterTab
              label={t('images.filters.all')}
              count={counts.all}
              selected={imageFilter === 'all'}
              onSelect={() => {
                setImageFilter('all')
              }}
            />
            <FilterTab
              label={t('images.filters.unused')}
              count={counts.unused}
              selected={imageFilter === 'unused'}
              onSelect={() => {
                setImageFilter('unused')
              }}
            />
            <FilterTab
              label={t('images.filters.dangling')}
              count={counts.dangling}
              selected={imageFilter === 'dangling'}
              onSelect={() => {
                setImageFilter('dangling')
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
              placeholder={t('images.filterPlaceholder')}
              aria-label={t('images.filterPlaceholder')}
              className="w-56 rounded-md border border-border-subtle bg-surface-raised py-1.5 pe-2 text-text-primary placeholder:text-text-muted focus:border-accent"
              style={{ paddingInlineStart: '1.75rem' }}
            />
          </div>

          <button
            type="button"
            onClick={() => {
              setPullOpen(true)
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-border-subtle px-2.5 py-1.5 text-text-muted transition-colors hover:border-accent hover:text-text-primary"
          >
            <Download size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
            {t('images.pull.action')}
          </button>

          {/* Separated from the benign controls, and disabled when there is nothing to
              sweep — a prune that would delete nothing should not look available (§9). */}
          <span aria-hidden="true" className="mx-1 h-5 w-px bg-border-subtle" />

          <button
            type="button"
            onClick={requestPrune}
            disabled={pruneCount === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-border-subtle px-2.5 py-1.5 text-status-error/80 transition-colors hover:border-status-error hover:text-status-error disabled:cursor-not-allowed disabled:border-border-subtle disabled:text-text-muted disabled:opacity-40"
          >
            <Trash2 size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
            {pruneScope === 'unused' ? t('images.pruneUnused') : t('images.pruneDangling')}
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
            icon={Layers}
            title={items.length === 0 ? t('images.emptyTitle') : t('images.noMatchesTitle')}
            body={items.length === 0 ? t('images.emptyBody') : t('images.noMatchesBody')}
          >
            {items.length === 0 ? (
              <button
                type="button"
                onClick={() => {
                  setPullOpen(true)
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-surface-base transition-colors hover:bg-accent-strong"
              >
                <Download size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
                {t('images.pull.action')}
              </button>
            ) : null}
          </EmptyState>
        ) : (
          <table className="w-full table-fixed border-collapse">
            <colgroup>
              <col />
              <col className="w-[8rem]" />
              <col className="w-[9rem]" />
              <col className="w-[7rem]" />
              <col className="w-[7.5rem]" />
              <col className="w-[5rem]" />
            </colgroup>
            <thead className="sticky top-0 z-10 bg-surface-base text-[11px] tracking-wide text-text-muted">
              <tr className="border-b border-border-subtle">
                <SortHeader label={t('images.columns.repository')} sortKey="name" first />
                <Th>{t('images.columns.id')}</Th>
                <Th>{t('images.columns.usage')}</Th>
                <SortHeader label={t('images.columns.size')} sortKey="size" />
                <SortHeader label={t('images.columns.created')} sortKey="created" />
                <Th align="end">{t('images.columns.actions')}</Th>
              </tr>
            </thead>
            <tbody>
              {visible.map((image) => (
                <ImageRow key={image.id} image={image} locale={locale} onRemove={requestRemove} />
              ))}
            </tbody>
          </table>
        )}
      </div>

      <PullDialog
        open={pullOpen}
        onClose={() => {
          setPullOpen(false)
        }}
        onPulled={() => {
          void load()
        }}
      />
    </div>
  )
}
