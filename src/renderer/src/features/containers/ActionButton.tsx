import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { ICON_SIZE, ICON_STROKE } from '@renderer/components/resource-icons'

/**
 * A row action, coloured by the state it produces.
 *
 * §9 keeps colour tied to status rather than decoration, and these controls hold to that
 * literally: start is the emerald a running container wears, pause the amber of a paused
 * one, restart the accent used for transitions, remove the red of data loss. Stopping is
 * deliberately the neutral tone — an exited container is not an error, and painting the
 * stop button red would put the same alarm on a routine action as on a destructive one.
 *
 * Every tone still resolves through the theme tokens; no component carries a raw colour.
 */
export type ActionTone = 'start' | 'pause' | 'stop' | 'restart' | 'inspect' | 'destructive'

const TONES: Record<ActionTone, string> = {
  start: 'text-status-running hover:bg-status-running/15',
  pause: 'text-status-paused hover:bg-status-paused/15',
  stop: 'text-text-muted hover:bg-surface-overlay hover:text-text-primary',
  restart: 'text-accent hover:bg-accent/15',
  inspect: 'text-text-muted hover:bg-surface-overlay hover:text-text-primary',
  destructive: 'text-status-error/70 hover:bg-status-error/15 hover:text-status-error'
}

const ACTIVE_TONE = 'bg-accent/15 text-accent'

export function ActionButton({
  icon: Icon,
  label,
  tone,
  onClick,
  disabled = false,
  active
}: {
  icon: LucideIcon
  label: string
  tone: ActionTone
  onClick: () => void
  disabled?: boolean
  /**
   * Set only on toggle-like actions whose surface can be open. Left undefined elsewhere so
   * one-shot actions are not announced as pressable toggles.
   */
  active?: boolean
}): ReactNode {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={`rounded-md p-1.5 transition-colors disabled:cursor-not-allowed disabled:text-text-muted disabled:opacity-30 disabled:hover:bg-transparent ${
        active === true ? ACTIVE_TONE : TONES[tone]
      }`}
    >
      <Icon size={ICON_SIZE.inline} strokeWidth={ICON_STROKE} aria-hidden="true" />
    </button>
  )
}
