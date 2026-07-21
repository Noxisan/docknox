import { create } from 'zustand'
import type { DockerError } from '@shared/types/docker-error'
import type { NetworkSummary } from '@shared/types/network'

/**
 * Network list mirrored from the engine (§6).
 */
interface NetworksStore {
  readonly items: readonly NetworkSummary[]
  readonly loading: boolean
  readonly error: DockerError | undefined
  load: () => Promise<void>
  clear: () => void
}

export const useNetworksStore = create<NetworksStore>((set) => ({
  items: [],
  loading: false,
  error: undefined,

  load: async () => {
    set({ loading: true })
    const result = await window.docknox.networks.list()
    if (result.ok) {
      set({ items: result.value, error: undefined, loading: false })
    } else {
      set({ error: result.error, loading: false })
    }
  },

  clear: () => {
    set({ items: [], error: undefined, loading: false })
  }
}))
