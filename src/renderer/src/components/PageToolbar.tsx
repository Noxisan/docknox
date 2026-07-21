import { RefreshCw, Search, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ICON_SIZE, ICON_STROKE } from './resource-icons'

/**
 * The controls every resource page carries above its list (§4, §9).
 *
 * Filter tabs, a search box, a destructive sweep and a refresh — in that order, with the
 * destructive one separated. Defining the arrangement once is what keeps four pages
 * looking like one application.
 */

export interface FilterOption<T extends string> {
  readonly value: T
  readonly label: string
  readonly count: number
}

/**
 * A set of mutually exclusive list filters.
 *
 * Deliberately *not* `role="tablist"`. These filter the table below rather than switching
 * between panels, there is no tabpanel for them to control, and claiming the tab pattern
 * would promise arrow-key navigation between views that do not exist. Toggle buttons
 * describe what they actually are, and each stays an ordinary stop in the Tab order.
 */
export function FilterTabs<T extends string>({
  label,
  options,
  value,
  onChange
}: {
  label: string
  options: readonly FilterOption<T>[]
  value: T
  onChange: (value: T) => void
}): ReactNode {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex items-center gap-0.5 rounded-lg border border-border-subtle p-0.5"
    >
      {options.map((option) => {
        const selected = option.value === value

        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            onClick={() => {
              onChange(option.value)
            }}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              selected
                ? 'bg-surface-overlay text-text-primary'
                : 'text-text-muted hover:text-text-primary'
            }`}
          >
            {option.label}
            <span className={`ms-1.5 text-[11px] ${selected ? 'text-accent' : 'text-text-muted'}`}>
              {option.count}
            </span>
          </button>
        )
      })}
    </div>
  )
}

export function SearchInput({
  value,
  onChange,
  placeholder
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
}): ReactNode {
  return (
    <div className="relative">
      <Search
        size={14}
        strokeWidth={ICON_STROKE}
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-text-muted"
        // Logical inset so the icon follows the text direction in an RTL layout (§9).
        style={{ insetInlineStart: '0.5rem' }}
      />
      <input
        type="search"
        value={value}
        onChange={(event) => {
          onChange(event.target.value)
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-56 rounded-md border border-border-subtle bg-surface-raised py-1.5 pe-2 text-text-primary placeholder:text-text-muted focus:border-accent"
        style={{ paddingInlineStart: '1.75rem' }}
      />
    </div>
  )
}

export function RefreshButton({
  onClick,
  busy
}: {
  onClick: () => void
  busy: boolean
}): ReactNode {
  const { t } = useTranslation()

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-label={t('system.refresh')}
      title={t('system.refresh')}
      className="rounded-md border border-border-subtle p-2 text-text-muted transition-colors hover:border-accent hover:text-text-primary disabled:opacity-40"
    >
      <RefreshCw
        size={ICON_SIZE.inline}
        strokeWidth={ICON_STROKE}
        className={busy ? 'animate-spin' : ''}
        aria-hidden="true"
      />
    </button>
  )
}

/**
 * A sweep that deletes things.
 *
 * Disabled when the count is zero: a prune that would remove nothing should not look
 * available, and pressing it to find out is not an answer (§9).
 */
export function PruneButton({
  label,
  count,
  onClick
}: {
  label: string
  count: number
  onClick: () => void
}): ReactNode {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={count === 0}
      className="inline-flex items-center gap-1.5 rounded-md border border-border-subtle px-2.5 py-1.5 text-status-error/80 transition-colors hover:border-status-error hover:text-status-error disabled:cursor-not-allowed disabled:border-border-subtle disabled:text-text-muted disabled:opacity-40"
    >
      <Trash2 size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
      {label}
      <span className="text-[11px]">{count}</span>
    </button>
  )
}

/** Keeps the destructive control from sitting flush against the benign ones (§9). */
export function ToolbarDivider(): ReactNode {
  return <span aria-hidden="true" className="mx-1 h-5 w-px bg-border-subtle" />
}
