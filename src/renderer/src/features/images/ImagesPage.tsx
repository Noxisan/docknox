import { Download, Layers } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ImagePruneScope, ImageSummary } from '@shared/types/image'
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
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { useEngineEvents } from '@renderer/hooks/useEngineEvents'
import { useTableSort } from '@renderer/hooks/useTableSort'
import { formatBytes } from '@renderer/lib/format'
import { useConnectionStore } from '@renderer/store/connection'
import { useDangerStore } from '@renderer/store/danger'
import { useImagesStore } from '@renderer/store/images'
import { ImageRow } from './ImageRow'
import { PullDialog } from './PullDialog'
import { TagImageDialog } from './TagImageDialog'
import { ImageHistoryDialog } from './ImageHistoryDialog'
import { DEFAULT_ASCENDING, sortImages } from './sort'

type ImageFilter = 'all' | 'unused' | 'dangling'

/** Image events that change the list, plus the container events that change usage counts. */
const IMAGE_ACTIONS = new Set(['pull', 'delete', 'untag', 'tag', 'import', 'load'])
const CONTAINER_ACTIONS = new Set(['create', 'destroy'])

export function ImagesPage(): ReactNode {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const connectionStatus = useConnectionStore((s) => s.state.status)
  const { items, loading, error, load, clear } = useImagesStore()
  const present = useDangerStore((s) => s.present)
  const describeError = useDockerErrorMessage()

  const [filter, setFilter] = useState('')
  const [imageFilter, setImageFilter] = useState<ImageFilter>('all')
  const { sortKey, ascending, toggle: toggleSort } = useTableSort(DEFAULT_ASCENDING, 'size')
  const [pullOpen, setPullOpen] = useState(false)
  const [tagTarget, setTagTarget] = useState<ImageSummary | undefined>(undefined)
  const [historyTarget, setHistoryTarget] = useState<ImageSummary | undefined>(undefined)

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

    return sortImages(filtered, { sortKey, ascending, locale })
  }, [items, filter, imageFilter, sortKey, ascending, locale])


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

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <PageHeader
        icon={Layers}
        title={t('nav.images')}
        summary={t('images.summary', {
          count: items.length,
          size: formatBytes(totalBytes, locale)
        })}
        summaryTitle={t('images.sizeNote')}
        filters={
          <FilterTabs
            label={t('images.filterByUsage')}
            value={imageFilter}
            onChange={setImageFilter}
            options={[
              { value: 'all', label: t('images.filters.all'), count: counts.all },
              { value: 'unused', label: t('images.filters.unused'), count: counts.unused },
              { value: 'dangling', label: t('images.filters.dangling'), count: counts.dangling }
            ]}
          />
        }
        search={
          <SearchInput
            value={filter}
            onChange={setFilter}
            placeholder={t('images.filterPlaceholder')}
          />
        }
        actions={
          <>
            <ToolbarButton
              icon={Download}
              label={t('images.pull.action')}
              onClick={() => {
                setPullOpen(true)
              }}
            />
            <PruneButton
              label={pruneScope === 'unused' ? t('images.pruneUnused') : t('images.pruneDangling')}
              count={pruneCount}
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
          <DataTable
            columns={['', 'w-[8rem]', 'w-[9rem]', 'w-[7rem]', 'w-[7.5rem]', 'w-[5rem]']}
            head={
              <>
                <SortHeader
                  first
                  label={t('images.columns.repository')}
                  active={sortKey === 'name'}
                  ascending={ascending}
                  onToggle={() => {
                    toggleSort('name')
                  }}
                />
                <Th>{t('images.columns.id')}</Th>
                <Th>{t('images.columns.usage')}</Th>
                <SortHeader
                  label={t('images.columns.size')}
                  active={sortKey === 'size'}
                  ascending={ascending}
                  onToggle={() => {
                    toggleSort('size')
                  }}
                />
                <SortHeader
                  label={t('images.columns.created')}
                  active={sortKey === 'created'}
                  ascending={ascending}
                  onToggle={() => {
                    toggleSort('created')
                  }}
                />
                <Th align="end">{t('images.columns.actions')}</Th>
              </>
            }
          >
            {visible.map((image) => (
              <ImageRow
                key={image.id}
                image={image}
                locale={locale}
                onTag={setTagTarget}
                onHistory={setHistoryTarget}
                onRemove={requestRemove}
              />
            ))}
          </DataTable>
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

      <TagImageDialog
        image={tagTarget}
        onClose={() => {
          setTagTarget(undefined)
        }}
        onTagged={() => {
          void load()
        }}
      />

      <ImageHistoryDialog
        image={historyTarget}
        onClose={() => {
          setHistoryTarget(undefined)
        }}
      />
    </div>
  )
}
