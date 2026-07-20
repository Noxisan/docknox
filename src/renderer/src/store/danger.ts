import { create } from 'zustand'
import type { DangerOutcome, DangerPlan, GuardError } from '@shared/types/danger'
import type { DockerError } from '@shared/types/docker-error'

/**
 * Holds the plan currently awaiting a decision (§7).
 *
 * There is exactly one at a time: a destructive confirmation is a modal decision, and
 * stacking them would make it ambiguous which one a click answers.
 */
interface DangerStore {
  readonly plan: DangerPlan | undefined
  readonly busy: boolean
  readonly error: GuardError | DockerError | undefined
  readonly lastOutcome: DangerOutcome | undefined
  present: (plan: DangerPlan) => void
  confirm: () => Promise<void>
  cancel: () => Promise<void>
  dismissOutcome: () => void
}

export const useDangerStore = create<DangerStore>((set, get) => ({
  plan: undefined,
  busy: false,
  error: undefined,
  lastOutcome: undefined,

  present: (plan) => {
    set({ plan, error: undefined, lastOutcome: undefined })
  },

  confirm: async () => {
    const plan = get().plan
    if (plan === undefined || get().busy) return

    set({ busy: true, error: undefined })
    const result = await window.docknox.danger.confirm(plan.token)

    if (result.ok) {
      set({ plan: undefined, busy: false, lastOutcome: result.value })
    } else {
      // The plan is spent either way — the guard consumes the token on the attempt — so
      // the dialog closes and the failure is reported rather than inviting a retry that
      // would be rejected as already-used.
      set({ plan: undefined, busy: false, error: result.error })
    }
  },

  cancel: async () => {
    const plan = get().plan
    set({ plan: undefined, busy: false })
    if (plan !== undefined) await window.docknox.danger.cancel(plan.token)
  },

  dismissOutcome: () => {
    set({ lastOutcome: undefined, error: undefined })
  }
}))
