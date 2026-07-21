import {
  CircleAlert,
  CircleCheck,
  CircleDot,
  CirclePause,
  CircleStop,
  HeartPulse,
  RefreshCw
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ContainerHealth, ContainerState } from '@shared/types/container'
import { ICON_STROKE } from '@renderer/components/resource-icons'

interface Presentation {
  readonly icon: LucideIcon
  readonly colour: string
  readonly labelKey: string
  readonly spin: boolean
}

/**
 * Container status presentation (§9).
 *
 * Two rules drive this: status is icon + colour + text so it never depends on colour
 * alone, and a cleanly exited container reads muted rather than red — a stopped container
 * is not an error, and colouring it like one trains people to ignore real failures.
 *
 * The badge is a tinted pill so state is legible as a shape at a glance in a dense table,
 * without the row itself taking on colour.
 */
function presentationFor(state: ContainerState, health: ContainerHealth): Presentation {
  if (health === 'unhealthy') {
    return {
      icon: HeartPulse,
      colour: 'bg-status-error/12 text-status-error',
      labelKey: 'status.unhealthy',
      spin: false
    }
  }

  switch (state) {
    case 'running':
      return health === 'starting'
        ? {
            icon: HeartPulse,
            colour: 'bg-status-paused/12 text-status-paused',
            labelKey: 'status.starting',
            spin: false
          }
        : {
            icon: CircleCheck,
            colour: 'bg-status-running/12 text-status-running',
            labelKey: 'status.running',
            spin: false
          }
    case 'paused':
      return {
        icon: CirclePause,
        colour: 'bg-status-paused/12 text-status-paused',
        labelKey: 'status.paused',
        spin: false
      }
    case 'restarting':
      return {
        icon: RefreshCw,
        colour: 'bg-accent/12 text-accent',
        labelKey: 'status.restarting',
        spin: true
      }
    case 'removing':
      return {
        icon: RefreshCw,
        colour: 'bg-accent/12 text-accent',
        labelKey: 'status.removing',
        spin: true
      }
    case 'created':
      return {
        icon: CircleDot,
        colour: 'bg-surface-overlay text-text-muted',
        labelKey: 'status.created',
        spin: false
      }
    case 'exited':
      return {
        icon: CircleStop,
        colour: 'bg-surface-overlay text-status-exited',
        labelKey: 'status.exited',
        spin: false
      }
    case 'dead':
      return {
        icon: CircleAlert,
        colour: 'bg-status-error/12 text-status-error',
        labelKey: 'status.dead',
        spin: false
      }
  }
}

export function StatusBadge({
  state,
  health
}: {
  readonly state: ContainerState
  readonly health: ContainerHealth
}): ReactNode {
  const { t } = useTranslation()
  const { icon: Icon, colour, labelKey, spin } = presentationFor(state, health)

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${colour}`}
    >
      <Icon
        size={12}
        strokeWidth={ICON_STROKE}
        className={spin ? 'animate-spin' : ''}
        aria-hidden="true"
      />
      {t(labelKey)}
    </span>
  )
}
