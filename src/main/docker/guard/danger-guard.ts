import { randomUUID } from 'node:crypto'
import type {
  DangerOperationKind,
  DangerOutcome,
  DangerPlan,
  DangerTarget,
  GuardError,
  GuardErrorKind
} from '@shared/types/danger'
import type { DockerError } from '@shared/types/docker-error'
import { err, ok, type Result } from '@shared/types/result'

/**
 * The single choke point for destructive operations (§7).
 *
 * The guard never learns how to delete anything. A service proposes a plan together with
 * the closure that would carry it out, and that closure is unreachable except through
 * `confirm` with a matching token. So "no destructive Engine call without a valid
 * confirmation" is a structural property here, not a convention someone has to remember.
 *
 * Tokens are single-use and expiring: a dialog left open while the world changed must not
 * still be able to fire, and a confirmation must never be replayable.
 */

/** Long enough to read an enumerated list, short enough that state is unlikely to drift. */
export const PLAN_TTL_MS = 5 * 60 * 1000

export type DangerExecutor = () => Promise<Result<DangerOutcome, DockerError>>

export interface DangerProposal {
  readonly kind: DangerOperationKind
  readonly targets: readonly DangerTarget[]
  readonly summaryKey: string
  readonly summaryParams?: Readonly<Record<string, string | number>>
}

const GUARD_MESSAGE_KEYS: Record<GuardErrorKind, string> = {
  'unknown-token': 'errors.guard.unknownToken',
  expired: 'errors.guard.expired',
  'already-used': 'errors.guard.alreadyUsed',
  'targets-changed': 'errors.guard.targetsChanged'
}

function guardError(kind: GuardErrorKind): GuardError {
  return { kind, messageKey: GUARD_MESSAGE_KEYS[kind] }
}

interface PendingPlan {
  readonly plan: DangerPlan
  readonly execute: DangerExecutor
  /** Flipped the instant confirmation starts, so a double-click cannot execute twice. */
  consumed: boolean
}

export class DangerGuard {
  readonly #pending = new Map<string, PendingPlan>()
  readonly #now: () => number

  constructor(now: () => number = Date.now) {
    this.#now = now
  }

  /**
   * Registers an intent to destroy something and returns the plan to show the user.
   * The executor is stored, never called here.
   */
  propose(proposal: DangerProposal, execute: DangerExecutor): DangerPlan {
    this.#evictExpired()

    const plan: DangerPlan = {
      token: randomUUID(),
      kind: proposal.kind,
      targets: proposal.targets,
      // Data loss is derived from the targets rather than asserted separately, so a
      // summary can never claim less damage than the enumerated list implies.
      destroysData: proposal.targets.some((target) => target.destroysData),
      summaryKey: proposal.summaryKey,
      summaryParams: proposal.summaryParams ?? {},
      expiresAtMs: this.#now() + PLAN_TTL_MS
    }

    this.#pending.set(plan.token, { plan, execute, consumed: false })
    return plan
  }

  /** Inspects a pending plan without consuming it. */
  peek(token: string): DangerPlan | undefined {
    const entry = this.#pending.get(token)
    if (entry === undefined || this.#isExpired(entry.plan)) return undefined
    return entry.plan
  }

  /**
   * The only path that runs a destructive executor.
   */
  async confirm(token: string): Promise<Result<DangerOutcome, GuardError | DockerError>> {
    const entry = this.#pending.get(token)

    if (entry === undefined) return err(guardError('unknown-token'))
    if (entry.consumed) return err(guardError('already-used'))
    if (this.#isExpired(entry.plan)) {
      this.#pending.delete(token)
      return err(guardError('expired'))
    }

    // Marked before awaiting: two confirmations racing must not both reach the engine.
    entry.consumed = true

    try {
      return await entry.execute()
    } finally {
      this.#pending.delete(token)
    }
  }

  /** Drops a plan the user backed out of. */
  cancel(token: string): void {
    this.#pending.delete(token)
  }

  /** Number of plans awaiting a decision — used by tests to prove nothing leaks. */
  pendingCount(): number {
    this.#evictExpired()
    return this.#pending.size
  }

  #isExpired(plan: DangerPlan): boolean {
    return this.#now() >= plan.expiresAtMs
  }

  #evictExpired(): void {
    for (const [token, entry] of this.#pending) {
      if (this.#isExpired(entry.plan)) this.#pending.delete(token)
    }
  }
}

export { guardError }

/** Distinguishes a guard refusal from an engine failure at the boundary. */
export function isGuardError(error: GuardError | DockerError): error is GuardError {
  return !('category' in error)
}

export function okOutcome(
  kind: DangerOperationKind,
  succeeded: readonly string[]
): Result<DangerOutcome, never> {
  return ok({ kind, succeeded, failed: [] })
}
