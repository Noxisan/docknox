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
    // The engine handshake runs while this snapshot is in flight, so a state can be pushed
    // before the snapshot resolves. That push is the newer truth: applying the snapshot on
    // top of it would roll the UI back to "not connected" for an engine already connected.
    let pushed = false

    const unsubscribe = window.docknox.connection.onChanged((state) => {
      pushed = true
      set({ state })
    })

    const [state, contexts] = await Promise.all([
      window.docknox.connection.status(),
      window.docknox.connection.listContexts()
    ])

    set({ contexts, ready: true, ...(pushed ? {} : { state }) })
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
