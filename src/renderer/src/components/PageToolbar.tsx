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
      className="flex items-center gap-0.5 rounded-lg border border-border-subtle bg-surface-raised p-1"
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
            className={`rounded-md px-3 py-1.5 text-[12px] transition-colors ${
              selected
                ? 'bg-surface-overlay font-medium text-text-primary'
                : 'text-text-muted hover:bg-surface-overlay/60 hover:text-text-primary'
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

/**
 * The list filter.
 *
 * Wide enough to hold what people actually type — a compose project and a service name run
 * well past twenty characters — and it grows into whatever room the header has left.
 */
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
    <div className="relative min-w-[16rem] flex-1 sm:max-w-md">
      <Search
        size={15}
        strokeWidth={ICON_STROKE}
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-text-muted"
        // Logical inset so the icon follows the text direction in an RTL layout (§9).
        style={{ insetInlineStart: '0.625rem' }}
      />
      <input
        type="search"
        value={value}
        onChange={(event) => {
          onChange(event.target.value)
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full rounded-lg border border-border-subtle bg-surface-raised py-2 pe-3 text-[13px] text-text-primary transition-colors placeholder:text-text-muted hover:border-text-muted/40 focus:border-accent"
        style={{ paddingInlineStart: '2.125rem' }}
      />
    </div>
  )
}

export function RefreshButton({
  onClick,
  busy,
  /** Set when there is nothing to refresh from — a disconnected engine, say. */
  disabled = false
}: {
  onClick: () => void
  busy: boolean
  disabled?: boolean
}): ReactNode {
  const { t } = useTranslation()

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy || disabled}
      aria-label={t('system.refresh')}
      title={t('system.refresh')}
      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle bg-surface-raised text-text-muted transition-colors hover:border-accent hover:text-text-primary disabled:opacity-40"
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
      className="inline-flex h-9 items-center gap-2 rounded-lg border border-border-subtle bg-surface-raised px-3 text-[13px] text-status-error/90 transition-colors hover:border-status-error hover:bg-status-error/10 hover:text-status-error disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-transparent disabled:text-text-muted disabled:opacity-40"
    >
      <Trash2 size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
      {label}
      <span className="rounded bg-status-error/15 px-1.5 py-px text-[11px] tabular-nums">
        {count}
      </span>
    </button>
  )
}

/** Keeps the destructive control from sitting flush against the benign ones (§9). */
export function ToolbarDivider(): ReactNode {
  return <span aria-hidden="true" className="mx-1 h-6 w-px bg-border-subtle" />
}

/**
 * A neutral toolbar action — an icon and a word, sized to match the others on the row.
 *
 * Every header button shares this shape so a row of controls reads as one set instead of
 * several borrowed ones.
 */
export function ToolbarButton({
  icon: Icon,
  label,
  onClick
}: {
  icon: typeof RefreshCw
  label: string
  onClick: () => void
}): ReactNode {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-9 items-center gap-2 rounded-lg border border-border-subtle bg-surface-raised px-3 text-[13px] text-text-muted transition-colors hover:border-accent hover:text-text-primary"
    >
      <Icon size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
      {label}
    </button>
  )
}
