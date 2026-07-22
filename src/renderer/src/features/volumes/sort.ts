import type { VolumeSummary } from '@shared/types/volume'

/** The columns the volume list can be ordered by. */
export type SortKey = 'name' | 'size' | 'created'

/** Sizes and dates read largest- and newest-first; names read A→Z. */
export const DEFAULT_ASCENDING: Record<SortKey, boolean> = {
  name: true,
  size: false,
  created: false
}

export interface SortContext {
  readonly sortKey: SortKey
  readonly ascending: boolean
  readonly locale: string
}

/**
 * Orders the volume list for display. Pure and total over {@link SortKey} (§10, §11). A
 * volume whose size the engine has not reported counts as zero, and ties always break by
 * name A→Z independent of direction, so the list stays stable as sizes fill in.
 */
export function sortVolumes(
  items: readonly VolumeSummary[],
  { sortKey, ascending, locale }: SortContext
): VolumeSummary[] {
  const direction = ascending ? 1 : -1
  const byName = (a: VolumeSummary, b: VolumeSummary): number =>
    a.name.localeCompare(b.name, locale)

  return [...items].sort((a, b) => {
    switch (sortKey) {
      case 'name':
        return byName(a, b) * direction
      case 'size':
        return ((a.sizeBytes ?? 0) - (b.sizeBytes ?? 0)) * direction || byName(a, b)
      case 'created':
        return (a.createdAtMs - b.createdAtMs) * direction || byName(a, b)
    }
  })
}
