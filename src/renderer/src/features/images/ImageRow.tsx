import { Container as ContainerIcon, History, Tag, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ImageSummary } from '@shared/types/image'
import { CopyButton } from '@renderer/components/CopyButton'
import { ICON_STROKE } from '@renderer/components/resource-icons'
import { ActionButton } from '@renderer/features/containers/ActionButton'
import { formatBytes, formatRelativeTime } from '@renderer/lib/format'

/** Tags beyond this collapse into a count; most images have one, a few have many. */
const TAGS_SHOWN = 2

export function ImageRow({
  image,
  locale,
  onTag,
  onHistory,
  onRemove
}: {
  image: ImageSummary
  locale: string
  onTag: (image: ImageSummary) => void
  onHistory: (image: ImageSummary) => void
  onRemove: (image: ImageSummary) => void
}): ReactNode {
  const { t } = useTranslation()

  const created = formatRelativeTime(image.createdAtMs, locale)
  const shownTags = image.tags.slice(0, TAGS_SHOWN)
  const hiddenTags = image.tags.length - shownTags.length

  return (
    <tr className="group border-b border-border-subtle transition-colors hover:bg-surface-raised">
      <td className="py-2 ps-3 pe-3">
        {image.dangling ? (
          // An untagged image has no name to show, and saying "<none>" the way the CLI
          // does explains nothing. Naming the state is more useful than echoing the engine.
          <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-overlay px-2 py-0.5 text-[11px] text-text-muted">
            {t('images.dangling')}
          </span>
        ) : (
          <div className="flex flex-col gap-0.5">
            {shownTags.map((tag) => (
              <span
                key={`${tag.repository}:${tag.tag}`}
                className="flex min-w-0 items-baseline gap-1.5"
                title={`${tag.repository}:${tag.tag}`}
              >
                <span className="dk-mono truncate text-[13px] text-text-primary">
                  {tag.repository}
                </span>
                <span className="dk-mono max-w-[50%] shrink-0 truncate rounded bg-surface-overlay px-1.5 py-px text-[11px] text-text-muted">
                  {tag.tag}
                </span>
              </span>
            ))}
            {hiddenTags > 0 ? (
              <span className="text-[11px] text-text-muted">
                {t('images.moreTags', { count: hiddenTags })}
              </span>
            ) : null}
          </div>
        )}
      </td>

      <td className="py-2 pe-3">
        <span className="inline-flex items-center gap-1">
          <span className="dk-mono text-[11px] text-text-muted" title={image.id}>
            {image.shortId}
          </span>
          {/* The full sha256 is the copy target, not the short form — it is what pins an
              image by digest. Kept out of the way until the row is hovered or the button is
              tabbed to, so the ID column stays calm across a long list (§9). */}
          <span className="opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
            <CopyButton value={image.id} label={t('common.copyImageId')} />
          </span>
        </span>
      </td>

      <td className="py-2 pe-3">
        {image.containerCount > 0 ? (
          <span
            className="inline-flex items-center gap-1.5 text-[11px] text-status-running"
            title={t('images.inUseTitle', { count: image.containerCount })}
          >
            <ContainerIcon size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
            {t('images.inUse', { count: image.containerCount })}
          </span>
        ) : (
          <span className="text-[11px] text-text-muted">{t('images.unused')}</span>
        )}
      </td>

      <td className="dk-mono whitespace-nowrap py-2 pe-3 text-[12px] text-text-muted">
        {formatBytes(image.sizeBytes, locale)}
      </td>

      <td className="whitespace-nowrap py-2 pe-3 text-[11px] text-text-muted">{created ?? '—'}</td>

      <td className="py-2 pe-3">
        <div className="flex items-center justify-end gap-0.5">
          <ActionButton
            icon={History}
            tone="inspect"
            label={t('images.actions.history')}
            onClick={() => {
              onHistory(image)
            }}
          />
          <ActionButton
            icon={Tag}
            tone="inspect"
            label={t('images.actions.tag')}
            onClick={() => {
              onTag(image)
            }}
          />
          <ActionButton
            icon={Trash2}
            tone="destructive"
            label={t('images.actions.remove')}
            onClick={() => {
              onRemove(image)
            }}
          />
        </div>
      </td>
    </tr>
  )
}
