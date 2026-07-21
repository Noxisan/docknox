import { create } from 'zustand'

/**
 * Which container's logs are open (§10 — no cross-component reaching).
 *
 * Held in a store rather than in the containers page, because the compose page opens logs
 * too and neither page should know the other exists. The panel itself still lives in the
 * container list, which is where a log view belongs.
 */
export interface LogTarget {
  readonly id: string
  readonly name: string
}

interface LogsStore {
  readonly target: LogTarget | undefined
  open: (target: LogTarget) => void
  close: () => void
}

export const useLogsStore = create<LogsStore>((set) => ({
  target: undefined,
  open: (target) => {
    set({ target })
  },
  close: () => {
    set({ target: undefined })
  }
}))
