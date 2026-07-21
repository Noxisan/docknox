/**
 * DangerGuard boundary types (§7).
 *
 * A destructive operation is described to the user *before* it can run: the plan
 * enumerates exactly what will be affected and states plainly whether data dies. The
 * renderer can only ever act on a plan it has been handed, never on a raw remove call.
 */

export type DangerOperationKind =
  | 'container.remove'
  | 'container.prune'
  | 'container.kill'
  | 'volume.remove'
  | 'image.remove'
  | 'image.prune'
  | 'network.remove'
  | 'system.prune'
  | 'compose.down'

/** One thing that will be affected. Batch operations enumerate every entry (§7). */
export interface DangerTarget {
  readonly id: string
  /** Human-facing name — a container name, volume name, image tag. */
  readonly label: string
  /** Secondary context, e.g. the image a container runs or a volume's size. */
  readonly detail?: string
  /** True when this specific target loses data if the operation proceeds. */
  readonly destroysData: boolean
}

export interface DangerPlan {
  /** Single-use, expiring proof that the user was shown this exact plan. */
  readonly token: string
  readonly kind: DangerOperationKind
  readonly targets: readonly DangerTarget[]
  /** True when confirming destroys data that cannot be recovered. */
  readonly destroysData: boolean
  /** i18n key for the consequence sentence; never a pre-built string (§10). */
  readonly summaryKey: string
  readonly summaryParams: Readonly<Record<string, string | number>>
  readonly expiresAtMs: number
}

export type GuardErrorKind = 'unknown-token' | 'expired' | 'already-used' | 'targets-changed'

export interface GuardError {
  readonly kind: GuardErrorKind
  readonly messageKey: string
}

export interface DangerOutcome {
  readonly kind: DangerOperationKind
  /** Targets the engine accepted. */
  readonly succeeded: readonly string[]
  /** Targets that failed, with the reason, so a partial batch reports honestly. */
  readonly failed: readonly { readonly id: string; readonly messageKey: string }[]
}
