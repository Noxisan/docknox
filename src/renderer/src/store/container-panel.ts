import { create } from 'zustand'

/**
 * Which container the side panel is showing, and which view of it (§10).
 *
 * Held in a store rather than in the containers page, because the compose page opens this
 * panel too and neither page should know the other exists. Details and logs share one slot
 * deliberately: two panels competing for the same edge of the window would be noise, and
 * they are two views of one container rather than two separate things.
 */
export type PanelView = 'details' | 'logs' | 'stats' | 'exec'

export interface PanelTarget {
  readonly id: string
  readonly name: string
}

interface ContainerPanelStore {
  readonly target: PanelTarget | undefined
  readonly view: PanelView
  open: (target: PanelTarget, view?: PanelView) => void
  setView: (view: PanelView) => void
  close: () => void
}

export const useContainerPanelStore = create<ContainerPanelStore>((set) => ({
  target: undefined,
  view: 'details',

  open: (target, view = 'details') => {
    set({ target, view })
  },

  setView: (view) => {
    set({ view })
  },

  close: () => {
    set({ target: undefined })
  }
}))
