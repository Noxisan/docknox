import type { ImageSummary } from '@shared/types/image'

/** The columns the image list can be ordered by. */
export type SortKey = 'name' | 'size' | 'created'

/**
 * The direction a column takes on its first click. Sizes and dates are asked largest- and
 * newest-first — that is the reclaimable-space question the list is scanned for — while a
 * name reads A→Z.
 */
export const DEFAULT_ASCENDING: Record<SortKey, boolean> = {
  name: true,
  size: false,
  created: false
}

/** The name an image sorts and is found under: its first tag, or the short id when untagged. */
export function primaryName(image: ImageSummary): string {
  const first = image.tags[0]
  return first === undefined ? image.shortId : `${first.repository}:${first.tag}`
}

export interface SortContext {
  readonly sortKey: SortKey
  readonly ascending: boolean
  readonly locale: string
}

/**
 * Orders the image list for display. Pure and total over {@link SortKey}, so the page holds
 * only the sort state and this stays unit-testable (§10, §11). Ties always break by name
 * A→Z, independent of direction, so equal-sized images keep a fixed order rather than
 * swapping as the list refreshes.
 */
export function sortImages(
  items: readonly ImageSummary[],
  { sortKey, ascending, locale }: SortContext
): ImageSummary[] {
  const direction = ascending ? 1 : -1
  const byName = (a: ImageSummary, b: ImageSummary): number =>
    primaryName(a).localeCompare(primaryName(b), locale)

  return [...items].sort((a, b) => {
    switch (sortKey) {
      case 'name':
        return byName(a, b) * direction
      case 'size':
        return (a.sizeBytes - b.sizeBytes) * direction || byName(a, b)
      case 'created':
        return (a.createdAtMs - b.createdAtMs) * direction || byName(a, b)
    }
  })
}
