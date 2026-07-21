import { create } from 'zustand'
import type { ComposeAction, ComposeProject } from '@shared/types/compose'
import type { DockerError } from '@shared/types/docker-error'

/**
 * Compose projects mirrored from the engine (§6).
 *
 * A project action touches several containers, so the project is marked busy for its
 * duration — the row must not offer "stop" again while half its services are still
 * stopping.
 */
interface ComposeStore {
  readonly items: readonly ComposeProject[]
  readonly loading: boolean
  readonly error: DockerError | undefined
  readonly busy: ReadonlySet<string>
  load: () => Promise<void>
  act: (action: ComposeAction) => Promise<void>
  clear: () => void
}

export const useComposeStore = create<ComposeStore>((set, get) => ({
  items: [],
  loading: false,
  error: undefined,
  busy: new Set<string>(),

  load: async () => {
    set({ loading: true })
    const result = await window.docknox.compose.list()
    if (result.ok) {
      set({ items: result.value, error: undefined, loading: false })
    } else {
      set({ error: result.error, loading: false })
    }
  },

  act: async (action) => {
    const busy = new Set(get().busy)
    busy.add(action.project)
    set({ busy })

    const result = await window.docknox.compose.act(action)

    const next = new Set(get().busy)
    next.delete(action.project)
    set({ busy: next, ...(result.ok ? {} : { error: result.error }) })

    await get().load()
  },

  clear: () => {
    set({ items: [], error: undefined, loading: false, busy: new Set<string>() })
  }
}))
