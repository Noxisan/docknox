import { TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { ICON_SIZE, ICON_STROKE } from './resource-icons'

/**
 * A page-level engine error (§10 — errors say what happened, in the app's voice).
 *
 * Takes an already-resolved message rather than a DockerError, so the caller decides how
 * to phrase it and this stays a presentation concern.
 */
export function ErrorBanner({ message }: { message: string }): ReactNode {
  return (
    <div
      role="alert"
      className="mx-6 mt-4 flex items-start gap-2 rounded-md border border-status-error bg-surface-raised p-3"
    >
      <TriangleAlert
        size={ICON_SIZE.inline}
        strokeWidth={ICON_STROKE}
        className="mt-0.5 shrink-0 text-status-error"
        aria-hidden="true"
      />
      <p className="text-text-primary">{message}</p>
    </div>
  )
}
