import { useCallback, useState } from 'react'

export interface SortState<K extends string> {
  readonly sortKey: K
  readonly ascending: boolean
}

/**
 * The next sort state after a column header is clicked: clicking the active column flips its
 * direction, clicking a different one jumps to that column's natural default (see the
 * per-list `DEFAULT_ASCENDING`). Pure, so the rule that every list obeys is pinned down in
 * one test rather than trusted four times over.
 */
export function nextSort<K extends string>(
  current: SortState<NoInfer<K>>,
  key: NoInfer<K>,
  defaults: Record<K, boolean>
): SortState<K> {
  if (key === current.sortKey) return { sortKey: key, ascending: !current.ascending }
  return { sortKey: key, ascending: defaults[key] }
}

export interface TableSort<K extends string> extends SortState<K> {
  /** Apply a header click for `key`, following {@link nextSort}. */
  readonly toggle: (key: K) => void
}

/**
 * Column sort state shared by every resource list (§10 — one definition, not four). The
 * initial direction is read from `defaults`, so a list never has to restate it, and the
 * toggle rule lives in {@link nextSort} rather than being hand-written per page.
 *
 * `defaults` must be a stable reference (the pages pass a module-level constant), so the
 * returned `toggle` keeps a stable identity across renders.
 */
export function useTableSort<K extends string>(
  defaults: Record<K, boolean>,
  initialKey: NoInfer<K>
): TableSort<K> {
  const [state, setState] = useState<SortState<K>>({
    sortKey: initialKey,
    ascending: defaults[initialKey]
  })

  const toggle = useCallback(
    (key: K) => {
      setState((current) => nextSort(current, key, defaults))
    },
    [defaults]
  )

  return { sortKey: state.sortKey, ascending: state.ascending, toggle }
}
