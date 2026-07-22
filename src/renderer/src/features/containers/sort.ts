import type { ContainerState, ContainerSummary } from '@shared/types/container'
import type { ContainerStats } from '@shared/types/stream'

/** The columns the container list can be ordered by. */
export type SortKey = 'name' | 'state' | 'created' | 'load'

/** Running first, then anything transitional, then the inert states. */
export const STATE_ORDER: Record<ContainerState, number> = {
  running: 0,
  restarting: 1,
  removing: 2,
  paused: 3,
  created: 4,
  exited: 5,
  dead: 6
}

/**
 * The direction a column takes on its first click — the one that answers the question the
 * column is there to answer. Name reads A→Z, the oldest container is the first one created,
 * running sorts to the top; load is asked when you are hunting the hot containers, so it
 * opens highest-first.
 */
export const DEFAULT_ASCENDING: Record<SortKey, boolean> = {
  name: true,
  state: true,
  created: true,
  load: false
}

export interface SortContext {
  readonly sortKey: SortKey
  readonly ascending: boolean
  readonly locale: string
  /** Latest CPU/memory sample per container id; absent for anything not reporting. */
  readonly samples: ReadonlyMap<string, ContainerStats>
}

/**
 * Orders the container list for display. Pure and total over {@link SortKey}, so the page
 * only holds the sort *state* and this stays unit-testable against fixtures (§10, §11).
 *
 * Ties always break by name A→Z, independent of the sort direction, so two otherwise-equal
 * rows keep a fixed order — the list never jitters between them as live values arrive, and
 * flipping the arrow does not scramble a run of equal rows.
 */
export function sortContainers(
  items: readonly ContainerSummary[],
  { sortKey, ascending, locale, samples }: SortContext
): ContainerSummary[] {
  const direction = ascending ? 1 : -1
  const byName = (a: ContainerSummary, b: ContainerSummary): number =>
    a.name.localeCompare(b.name, locale)

  return [...items].sort((a, b) => {
    switch (sortKey) {
      case 'name':
        return byName(a, b) * direction
      case 'created':
        return (a.createdAtMs - b.createdAtMs) * direction || byName(a, b)
      case 'state':
        return (STATE_ORDER[a.state] - STATE_ORDER[b.state]) * direction || byName(a, b)
      case 'load': {
        const la = samples.get(a.id)?.cpuPercent
        const lb = samples.get(b.id)?.cpuPercent
        // A container reports load only while running. Anything without a sample has no
        // load to rank, so it sinks to the bottom whichever way the column points — it
        // never leads the list just because the sort was flipped to descending.
        if (la === undefined && lb === undefined) return byName(a, b)
        if (la === undefined) return 1
        if (lb === undefined) return -1
        return (la - lb) * direction || byName(a, b)
      }
    }
  })
}
