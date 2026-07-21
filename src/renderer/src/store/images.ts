import { create } from 'zustand'
import type { DockerError } from '@shared/types/docker-error'
import type { ImageSummary } from '@shared/types/image'

/**
 * Image list mirrored from the engine.
 *
 * Like containers, nothing here is patched optimistically: a removal is reflected only
 * once the engine has been re-read, because the engine is the source of truth (§6).
 */
interface ImagesStore {
  readonly items: readonly ImageSummary[]
  readonly loading: boolean
  readonly error: DockerError | undefined
  load: () => Promise<void>
  clear: () => void
}

export const useImagesStore = create<ImagesStore>((set) => ({
  items: [],
  loading: false,
  error: undefined,

  load: async () => {
    set({ loading: true })
    const result = await window.docknox.images.list()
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
