import { create } from 'zustand'
import type { DockerError } from '@shared/types/docker-error'
import type { VolumeSummary } from '@shared/types/volume'

/**
 * Volume list mirrored from the engine (§6).
 */
interface VolumesStore {
  readonly items: readonly VolumeSummary[]
  readonly loading: boolean
  readonly error: DockerError | undefined
  load: () => Promise<void>
  clear: () => void
}

export const useVolumesStore = create<VolumesStore>((set) => ({
  items: [],
  loading: false,
  error: undefined,

  load: async () => {
    set({ loading: true })
    const result = await window.docknox.volumes.list()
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
