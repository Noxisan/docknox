import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { ICON_STROKE } from './resource-icons'

interface EmptyStateProps {
  readonly icon: LucideIcon
  readonly title: string
  readonly body: string
  readonly children?: ReactNode
}

/**
 * §9: an empty state is an invitation, not a shrug — it says what to do next, and the
 * action to do it sits right there.
 */
export function EmptyState({ icon: Icon, title, body, children }: EmptyStateProps): ReactNode {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
      <Icon size={28} strokeWidth={ICON_STROKE} className="text-text-muted" aria-hidden="true" />
      <h2 className="text-base font-medium text-text-primary">{title}</h2>
      <p className="max-w-md text-text-muted">{body}</p>
      {children !== undefined ? <div className="mt-2 flex flex-col gap-2">{children}</div> : null}
    </div>
  )
}
