import { Cloud, GripVertical, Plus, Search, Star, TriangleAlert } from 'lucide-react'
import { useCallback, useMemo, useState, type DragEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { CATALOGUE, CATEGORIES, type CatalogueService } from '@shared/catalogue/services'
import type { HubImage } from '@shared/types/hub'
import { ICON_STROKE } from '@renderer/components/resource-icons'
import { useDockerErrorMessage } from '@renderer/features/connection/useDockerErrorMessage'
import { useRovingFocus } from '@renderer/hooks/useRovingFocus'
import { formatCount } from '@renderer/lib/format'
import { StepLabel } from './StepLabel'

/** Where blocks can come from. Order matters: it is the arrow-key order too. */
const SOURCES = ['catalogue', 'hub'] as const

/** The list these tabs switch between, so each tab can name what it controls. */
const PALETTE_BODY_ID = 'wizard-palette-body'

/** The payload a dragged block carries, so the canvas knows what was dropped. */
export const DRAG_TYPE = 'application/x-docknox-block'

export interface DragPayload {
  readonly source: 'catalogue' | 'hub'
  readonly id: string
}

export function encodeDrag(payload: DragPayload): string {
  return `${payload.source}:${payload.id}`
}

export function decodeDrag(raw: string): DragPayload | undefined {
  const separator = raw.indexOf(':')
  if (separator === -1) return undefined

  const source = raw.slice(0, separator)
  const id = raw.slice(separator + 1)
  if ((source !== 'catalogue' && source !== 'hub') || id.length === 0) return undefined

  return { source, id }
}

function Block({
  title,
  subtitle,
  meta,
  payload,
  onAdd,
  disabled = false
}: {
  title: string
  subtitle: string
  meta?: ReactNode
  payload: DragPayload
  onAdd: () => void
  disabled?: boolean
}): ReactNode {
  const { t } = useTranslation()

  const onDragStart = (event: DragEvent<HTMLDivElement>): void => {
    event.dataTransfer.setData(DRAG_TYPE, encodeDrag(payload))
    event.dataTransfer.effectAllowed = 'copy'
  }

  return (
    <div
      draggable={!disabled}
      onDragStart={onDragStart}
      className={`group flex items-start gap-2 rounded-md border border-border-subtle bg-surface-base px-2.5 py-2 transition-colors ${
        disabled ? 'opacity-40' : 'hover:border-accent'
      }`}
    >
      <GripVertical
        size={14}
        strokeWidth={ICON_STROKE}
        aria-hidden="true"
        className="mt-0.5 shrink-0 cursor-grab text-text-muted"
      />

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="truncate text-[13px] text-text-primary">{title}</span>
          {meta}
        </div>
        <p className="truncate text-[11px] text-text-muted" title={subtitle}>
          {subtitle}
        </p>
      </div>

      {/* Dragging is the nice way; this button is the one that works with a keyboard (§9). */}
      <button
        type="button"
        onClick={onAdd}
        disabled={disabled}
        title={disabled ? t('wizard.alreadyAdded') : t('wizard.add')}
        aria-label={`${t('wizard.add')}: ${title}`}
        className="rounded p-1 text-text-muted transition-colors hover:bg-status-running/15 hover:text-status-running disabled:cursor-not-allowed"
      >
        <Plus size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
      </button>
    </div>
  )
}

export function CataloguePalette({
  usedIds,
  onAddCatalogue,
  onAddHub
}: {
  usedIds: ReadonlySet<string>
  onAddCatalogue: (id: string) => void
  onAddHub: (reference: string) => void
}): ReactNode {
  const { t } = useTranslation()
  const describeError = useDockerErrorMessage()

  const [tab, setTab] = useState<'catalogue' | 'hub'>('catalogue')
  const { itemProps } = useRovingFocus(SOURCES, tab, setTab)
  const [filter, setFilter] = useState('')
  const [hubQuery, setHubQuery] = useState('')
  const [hubResults, setHubResults] = useState<readonly HubImage[]>([])
  const [hubSearching, setHubSearching] = useState(false)
  const [hubError, setHubError] = useState<ReturnType<typeof describeError> | undefined>(undefined)
  const [hubSearched, setHubSearched] = useState(false)

  const grouped = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    const matches = (service: CatalogueService): boolean =>
      needle.length === 0 ||
      service.name.toLowerCase().includes(needle) ||
      service.image.toLowerCase().includes(needle) ||
      service.category.includes(needle)

    return CATEGORIES.map((category) => ({
      category,
      services: CATALOGUE.filter((service) => service.category === category && matches(service))
    })).filter((group) => group.services.length > 0)
  }, [filter])

  const runHubSearch = useCallback(async (): Promise<void> => {
    const query = hubQuery.trim()
    if (query.length === 0) return

    setHubSearching(true)
    setHubError(undefined)

    const result = await window.docknox.hub.search(query)

    setHubSearching(false)
    setHubSearched(true)
    if (result.ok) setHubResults(result.value)
    else {
      setHubResults([])
      setHubError(describeError(result.error))
    }
  }, [hubQuery, describeError])

  return (
    <div className="flex min-h-0 w-72 shrink-0 flex-col border-e border-border-subtle">
      {/* Same height as the canvas's own step row, so the two headings sit on one line. */}
      <div className="border-b border-border-subtle px-3 py-3">
        <StepLabel step={1} label={t('wizard.steps.pick')} />
      </div>

      <div role="tablist" aria-label={t('wizard.sources')} className="flex gap-1 p-2">
        {SOURCES.map((value, index) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            aria-controls={PALETTE_BODY_ID}
            {...itemProps(index)}
            onClick={() => {
              setTab(value)
            }}
            className={`flex-1 rounded-md px-2 py-1 transition-colors ${
              tab === value
                ? 'bg-surface-overlay text-text-primary'
                : 'text-text-muted hover:text-text-primary'
            }`}
          >
            {t(`wizard.tabs.${value}`)}
          </button>
        ))}
      </div>

      {tab === 'catalogue' ? (
        <>
          <div className="relative px-2 pb-2">
            <Search
              size={14}
              strokeWidth={ICON_STROKE}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-text-muted"
              style={{ insetInlineStart: '1.25rem' }}
            />
            <input
              type="search"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value)
              }}
              placeholder={t('wizard.filterBlocks')}
              aria-label={t('wizard.filterBlocks')}
              className="w-full rounded-md border border-border-subtle bg-surface-base py-1.5 pe-2 text-text-primary placeholder:text-text-muted focus:border-accent"
              style={{ paddingInlineStart: '1.75rem' }}
            />
          </div>

          <div id={PALETTE_BODY_ID} role="tabpanel" className="flex-1 overflow-y-auto px-2 pb-2">
            {grouped.map((group) => (
              <section key={group.category} className="mb-3">
                <h3 className="mb-1 px-0.5 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                  {t(`wizard.categories.${group.category}`)}
                </h3>
                <div className="flex flex-col gap-1">
                  {group.services.map((service) => (
                    <Block
                      key={service.id}
                      title={service.name}
                      subtitle={t(service.descriptionKey)}
                      payload={{ source: 'catalogue', id: service.id }}
                      disabled={usedIds.has(service.id)}
                      onAdd={() => {
                        onAddCatalogue(service.id)
                      }}
                      meta={
                        <span className="dk-mono shrink-0 text-[10px] text-text-muted">
                          {service.tag}
                        </span>
                      }
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </>
      ) : (
        <>
          <form
            className="px-2 pb-2"
            onSubmit={(event) => {
              event.preventDefault()
              void runHubSearch()
            }}
          >
            <div className="relative">
              <Cloud
                size={14}
                strokeWidth={ICON_STROKE}
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-text-muted"
                style={{ insetInlineStart: '0.5rem' }}
              />
              <input
                type="search"
                value={hubQuery}
                onChange={(e) => {
                  setHubQuery(e.target.value)
                }}
                placeholder={t('wizard.searchHub')}
                aria-label={t('wizard.searchHub')}
                className="w-full rounded-md border border-border-subtle bg-surface-base py-1.5 pe-2 text-text-primary placeholder:text-text-muted focus:border-accent"
                style={{ paddingInlineStart: '1.75rem' }}
              />
            </div>
            {/* §8: the one place docknox leaves the machine, said plainly rather than buried. */}
            <p className="mt-1.5 px-0.5 text-[10px] leading-snug text-text-muted">
              {t('wizard.hubNotice')}
            </p>
          </form>

          <div id={PALETTE_BODY_ID} role="tabpanel" className="flex-1 overflow-y-auto px-2 pb-2">
            {hubError !== undefined ? (
              <p
                role="alert"
                className="flex items-start gap-1.5 px-0.5 text-[11px] text-status-error"
              >
                <TriangleAlert
                  size={12}
                  strokeWidth={ICON_STROKE}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0"
                />
                {hubError}
              </p>
            ) : hubSearching ? (
              <p className="px-0.5 text-[11px] text-text-muted">{t('wizard.searching')}</p>
            ) : hubResults.length === 0 ? (
              <p className="px-0.5 text-[11px] text-text-muted">
                {hubSearched ? t('wizard.hubNoResults') : t('wizard.hubIdle')}
              </p>
            ) : (
              <div className="flex flex-col gap-1">
                {hubResults.map((image) => (
                  <Block
                    key={image.name}
                    title={image.reference}
                    subtitle={
                      image.description.length > 0 ? image.description : t('wizard.noDescription')
                    }
                    payload={{ source: 'hub', id: image.reference }}
                    onAdd={() => {
                      onAddHub(image.reference)
                    }}
                    meta={
                      <span className="flex shrink-0 items-center gap-1 text-[10px] text-text-muted">
                        {image.official ? (
                          <span className="rounded bg-accent/15 px-1 text-accent">
                            {t('wizard.official')}
                          </span>
                        ) : null}
                        <Star size={10} strokeWidth={ICON_STROKE} aria-hidden="true" />
                        {formatCount(image.stars, 'en')}
                      </span>
                    }
                  />
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
