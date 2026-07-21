import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { ICON_STROKE } from './resource-icons'

/**
 * The band at the top of every resource page (§9).
 *
 * Two rows rather than one crowded line: the page says what it is and how much of it there
 * is, and the controls sit beneath on their own baseline. Cramming a title, a count, three
 * filters, a search box and four buttons onto one row is what made these read as assembled
 * rather than designed — and it left the search box the width of a word.
 */
export function PageHeader({
  icon: Icon,
  title,
  summary,
  summaryTitle,
  filters,
  search,
  actions
}: {
  icon: LucideIcon
  title: string
  summary: string
  /** Optional tooltip for a figure that needs a caveat. */
  summaryTitle?: string | undefined
  filters?: ReactNode
  search?: ReactNode
  actions?: ReactNode
}): ReactNode {
  // A page with no filters and no search has nothing to fill a second row with, so its
  // actions ride up beside the title instead of floating alone under it.
  const secondRow = filters !== undefined || search !== undefined

  return (
    <header className="shrink-0 border-b border-border-subtle bg-surface-base">
      <div className={`flex items-center gap-3 px-6 pt-4 ${secondRow ? 'pb-3' : 'pb-4'}`}>
        {/* The page's own resource icon, so the header answers "where am I" before the
            text is read — the same glyph the sidebar and every row use (§9). */}
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-overlay text-accent">
          <Icon size={18} strokeWidth={ICON_STROKE} aria-hidden="true" />
        </span>

        <div className="min-w-0">
          <h1 className="text-[15px] font-medium leading-tight text-text-primary">{title}</h1>
          <p className="truncate text-[11px] text-text-muted" title={summaryTitle}>
            {summary}
          </p>
        </div>

        {!secondRow && actions !== undefined ? (
          <div className="ms-auto flex items-center gap-2">{actions}</div>
        ) : null}
      </div>

      {secondRow ? (
        <div className="flex flex-wrap items-center gap-2 px-6 pb-3">
          {filters}
          {search}
          {/* Actions push to the trailing edge, so the destructive ones are never where a
              hand lands by habit. */}
          {actions === undefined ? null : (
            <div className="ms-auto flex items-center gap-2">{actions}</div>
          )}
        </div>
      ) : null}
    </header>
  )
}
