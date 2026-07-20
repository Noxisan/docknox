import { create } from 'zustand'
import type { ContainerAction, ContainerSummary } from '@shared/types/container'
import type { DockerError } from '@shared/types/docker-error'

/**
 * Container list mirrored from the engine.
 *
 * Actions never optimistically patch a row. docknox re-reads the list once the engine has
 * emitted the corresponding event, because the engine is the source of truth and a
 * hand-maintained copy would eventually drift from it (§6).
 */
interface ContainersStore {
  readonly items: readonly ContainerSummary[]
  readonly loading: boolean
  readonly error: DockerError | undefined
  /** Ids with an action in flight, so their row can show progress without blocking others. */
  readonly busy: ReadonlySet<string>
  load: () => Promise<void>
  act: (action: ContainerAction) => Promise<void>
  clear: () => void
}

export const useContainersStore = create<ContainersStore>((set, get) => ({
  items: [],
  loading: false,
  error: undefined,
  busy: new Set<string>(),

  load: async () => {
    set({ loading: true })
    const result = await window.docknox.containers.list()
    if (result.ok) {
      set({ items: result.value, error: undefined, loading: false })
    } else {
      set({ error: result.error, loading: false })
    }
  },

  act: async (action) => {
    const busy = new Set(get().busy)
    busy.add(action.id)
    set({ busy })

    const result = await window.docknox.containers.act(action)

    const next = new Set(get().busy)
    next.delete(action.id)
    set({ busy: next, ...(result.ok ? {} : { error: result.error }) })

    // The event stream will also trigger a refresh, but re-reading immediately keeps the
    // row honest even if events are unavailable for any reason.
    await get().load()
  },

  clear: () => {
    set({ items: [], error: undefined, loading: false, busy: new Set<string>() })
  }
}))
