import { create } from 'zustand'
import type { ConnectionState, EngineContext } from '@shared/types/engine'

/**
 * Connection state mirrored from the main process.
 *
 * The store never derives connection state on its own — it only reflects what the main
 * process reports, because the engine is the source of truth (§6).
 */
interface ConnectionStore {
  readonly state: ConnectionState
  readonly contexts: readonly EngineContext[]
  readonly ready: boolean
  initialise: () => Promise<() => void>
  connect: (contextId: string) => Promise<void>
  disconnect: () => Promise<void>
  refreshContexts: () => Promise<void>
}

export const useConnectionStore = create<ConnectionStore>((set) => ({
  state: { status: 'disconnected' },
  contexts: [],
  ready: false,

  initialise: async () => {
    const unsubscribe = window.docknox.connection.onChanged((state) => {
      set({ state })
    })
    const [state, contexts] = await Promise.all([
      window.docknox.connection.status(),
      window.docknox.connection.listContexts()
    ])
    set({ state, contexts, ready: true })
    return unsubscribe
  },

  connect: async (contextId: string) => {
    const result = await window.docknox.connection.connect(contextId)
    // On failure the main process has already broadcast the error state, so there is
    // nothing to set here — reflecting it twice would risk the two diverging.
    if (result.ok) set({ state: result.value })
  },

  disconnect: async () => {
    const state = await window.docknox.connection.disconnect()
    set({ state })
  },

  refreshContexts: async () => {
    set({ contexts: await window.docknox.connection.listContexts() })
  }
}))
