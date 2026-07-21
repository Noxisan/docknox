import { ArrowDown, ArrowUp } from 'lucide-react'
import type { ReactNode } from 'react'
import { ICON_STROKE } from './resource-icons'

/**
 * Table primitives shared by every resource list (§4 — one definition, not four).
 *
 * Every page lists things the engine reports, so they share a shape: a sticky header, a
 * first column that lines up with the row's selection edge, and sortable columns that say
 * which way they are sorted. Keeping that here is what stops the lists drifting apart.
 */

export interface ThProps {
  children: ReactNode
  align?: 'start' | 'end'
  /**
   * The leading column carries the same 2px transparent edge the rows use for their
   * selection marker, so header and body stay on one grid.
   */
  first?: boolean
  sortState?: 'ascending' | 'descending' | 'none'
}

export function Th({ children, align = 'start', first = false, sortState }: ThProps): ReactNode {
  return (
    <th
      scope="col"
      aria-sort={sortState}
      // `uppercase` lives here rather than on the row, so a sortable header — whose label
      // sits inside a button, which preflight resets — is cased like the plain ones.
      className={`py-2 pe-3 font-medium uppercase ${align === 'end' ? 'text-end' : 'text-start'} ${
        first ? 'border-s-2 border-s-transparent ps-3' : ''
      }`}
    >
      {children}
    </th>
  )
}

/** A column header that sorts. `active` decides both the arrow and the emphasis. */
export function SortHeader({
  label,
  active,
  ascending,
  onToggle,
  first = false
}: {
  label: string
  active: boolean
  ascending: boolean
  onToggle: () => void
  first?: boolean
}): ReactNode {
  return (
    <Th first={first} sortState={active ? (ascending ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        onClick={onToggle}
        className={`inline-flex items-center gap-1 uppercase transition-colors hover:text-text-primary ${
          active ? 'text-text-primary' : ''
        }`}
      >
        {label}
        {active ? (
          ascending ? (
            <ArrowUp size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
          ) : (
            <ArrowDown size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
          )
        ) : null}
      </button>
    </Th>
  )
}

/**
 * The table frame itself.
 *
 * `table-fixed` with a minimum width on purpose: a side panel takes roughly a third of the
 * window, and fixed columns squeezed below their content overlap rather than shrink. The
 * floor keeps rows readable and lets the list scroll instead.
 */
export function DataTable({
  columns,
  head,
  children
}: {
  /** Tailwind width classes, one per column; an empty string lets that column flex. */
  columns: readonly string[]
  head: ReactNode
  children: ReactNode
}): ReactNode {
  return (
    // The gutter puts the first column's text on the same vertical line as the page title
    // above it (the row's own ps-3 plus its 2px selection edge make up the rest). A list
    // that starts a few pixels left of its own heading is what reads as "assembled".
    <div className="px-2.5">
      <table className="w-full min-w-[58rem] table-fixed border-collapse">
        <colgroup>
          {columns.map((width, index) => (
            // Columns are positional and never reorder, so the index is the identity.
            <col key={`${index}-${width}`} className={width} />
          ))}
        </colgroup>
        <thead className="sticky top-0 z-10 bg-surface-base text-[11px] tracking-wide text-text-muted">
          <tr className="border-b border-border-subtle">{head}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}
