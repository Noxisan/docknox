import type { NetworkSummary } from '@shared/types/network'

/** The columns the network list can be ordered by. */
export type SortKey = 'name' | 'driver' | 'created'

/** Name and driver read A→Z; the created column opens newest-first. */
export const DEFAULT_ASCENDING: Record<SortKey, boolean> = {
  name: true,
  driver: true,
  created: false
}

export interface SortContext {
  readonly sortKey: SortKey
  readonly ascending: boolean
  readonly locale: string
}

/**
 * Orders the network list for display. Pure and total over {@link SortKey} (§10, §11). Ties
 * — including networks that share a driver — always break by name A→Z independent of
 * direction, so a run of same-driver networks keeps a fixed, readable order.
 */
export function sortNetworks(
  items: readonly NetworkSummary[],
  { sortKey, ascending, locale }: SortContext
): NetworkSummary[] {
  const direction = ascending ? 1 : -1
  const byName = (a: NetworkSummary, b: NetworkSummary): number =>
    a.name.localeCompare(b.name, locale)

  return [...items].sort((a, b) => {
    switch (sortKey) {
      case 'name':
        return byName(a, b) * direction
      case 'driver':
        return a.driver.localeCompare(b.driver, locale) * direction || byName(a, b)
      case 'created':
        return (a.createdAtMs - b.createdAtMs) * direction || byName(a, b)
    }
  })
}
