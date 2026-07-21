import { create } from 'zustand'
import type { StreamSubscription } from '@shared/ipc-channels'
import type { ContainerStats } from '@shared/types/stream'

/**
 * Live resource use for the containers currently on screen (§6).
 *
 * One subscription per running container, which is what `docker stats` does and what the
 * engine expects. They are cheap to hold and expensive to churn, so this reconciles the
 * set rather than tearing everything down whenever the list re-renders: a container that
 * was already being watched keeps its stream, and its samples keep flowing.
 *
 * Stopped containers are never subscribed. They report nothing, and asking costs a stream
 * that would sit silent forever.
 */

/** What changed between the containers being watched and the ones that should be. */
export function diffTracked(
  current: Iterable<string>,
  next: readonly string[]
): { readonly add: string[]; readonly remove: string[] } {
  const wanted = new Set(next)
  const held = new Set(current)

  return {
    add: next.filter((id) => !held.has(id)),
    remove: [...held].filter((id) => !wanted.has(id))
  }
}

interface ContainerStatsStore {
  /** Latest sample per container id; absent until the first one arrives. */
  readonly samples: ReadonlyMap<string, ContainerStats>
  /** Subscribes to exactly these containers, leaving existing streams alone. */
  track: (ids: readonly string[]) => void
  clear: () => void
}

/**
 * Held outside the store because these are live handles, not state: putting them in the
 * store would make every arriving sample a reason to re-render everything holding one.
 */
const subscriptions = new Map<string, StreamSubscription | 'pending'>()

export const useContainerStatsStore = create<ContainerStatsStore>((set, get) => ({
  samples: new Map(),

  track: (ids) => {
    const { add, remove } = diffTracked(subscriptions.keys(), ids)

    for (const id of remove) {
      const handle = subscriptions.get(id)
      subscriptions.delete(id)
      if (handle !== undefined && handle !== 'pending') handle.dispose()

      const samples = new Map(get().samples)
      if (samples.delete(id)) set({ samples })
    }

    for (const id of add) {
      // Marked before the await so a second reconcile in the same tick cannot open a
      // duplicate stream for the same container.
      subscriptions.set(id, 'pending')

      void window.docknox.streams
        .subscribe({ kind: 'stats', containerId: id }, (frame) => {
          if (frame.type !== 'stats') return
          set({ samples: new Map(get().samples).set(id, frame.stats) })
        })
        .then((result) => {
          if (!result.ok) {
            subscriptions.delete(id)
            return
          }
          // The container may have stopped while the subscription was opening.
          if (subscriptions.get(id) !== 'pending') {
            result.value.dispose()
            return
          }
          subscriptions.set(id, result.value)
        })
    }
  },

  clear: () => {
    for (const handle of subscriptions.values()) {
      if (handle !== 'pending') handle.dispose()
    }
    subscriptions.clear()
    set({ samples: new Map() })
  }
}))
