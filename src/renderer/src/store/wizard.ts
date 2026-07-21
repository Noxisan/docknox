import { create } from 'zustand'
import { CATALOGUE_BY_ID } from '@shared/catalogue/services'
import type { StackTemplate } from '@shared/catalogue/templates'
import { slugifyProject } from '@shared/stack-naming'
import type { DockerError } from '@shared/types/docker-error'
import type { StackProgress, StackResult, StackService } from '@shared/types/stack'
import {
  fromCatalogue,
  fromHub,
  missingRequirements,
  resolveStack,
  uniqueId
} from '@renderer/features/wizard/blueprint'

/**
 * The wizard's working copy of a stack.
 *
 * Nothing here touches the engine until `build` is called: adding, configuring and
 * removing blocks is all local editing of a blueprint the user can still throw away.
 */
interface WizardStore {
  readonly open: boolean
  readonly project: string
  readonly services: readonly StackService[]
  readonly building: boolean
  readonly progress: StackProgress | undefined
  readonly result: StackResult | undefined
  readonly error: DockerError | undefined

  openWizard: () => void
  closeWizard: () => void
  setProject: (name: string) => void
  addCatalogueService: (id: string) => void
  addHubImage: (reference: string) => void
  applyTemplate: (template: StackTemplate) => void
  updateService: (id: string, patch: Partial<StackService>) => void
  removeService: (id: string) => void
  clearStack: () => void
  build: () => Promise<void>
  dismissResult: () => void
}

const DEFAULT_PROJECT = 'my-stack'

export const useWizardStore = create<WizardStore>((set, get) => ({
  open: false,
  project: DEFAULT_PROJECT,
  services: [],
  building: false,
  progress: undefined,
  result: undefined,
  error: undefined,

  openWizard: () => {
    set({ open: true, error: undefined, result: undefined })
  },

  closeWizard: () => {
    // A build in flight is not cancellable mid-way — the engine is already creating — so
    // the modal stays put rather than pretending the work stopped.
    if (get().building) return
    set({ open: false })
  },

  setProject: (name) => {
    set({ project: slugifyProject(name) })
  },

  addCatalogueService: (id) => {
    const service = CATALOGUE_BY_ID.get(id)
    if (service === undefined) return

    const current = get().services
    if (current.some((existing) => existing.id === id)) return

    // Pull in what it cannot run without, so dropping phpMyAdmin brings its database.
    const added = [...current, fromCatalogue(service)]
    const missing = missingRequirements(added)
      .map((missingId) => CATALOGUE_BY_ID.get(missingId))
      .filter((candidate): candidate is NonNullable<typeof candidate> => candidate !== undefined)
      .map(fromCatalogue)

    set({ services: [...added, ...missing] })
  },

  addHubImage: (reference) => {
    const current = get().services
    const taken = new Set(current.map((service) => service.id))
    set({ services: [...current, fromHub(reference, taken)] })
  },

  applyTemplate: (template) => {
    const services: StackService[] = []
    const taken = new Set<string>()

    for (const id of template.serviceIds) {
      const catalogueService = CATALOGUE_BY_ID.get(id)
      if (catalogueService === undefined) continue
      services.push(fromCatalogue(catalogueService))
      taken.add(uniqueId(id, taken))
    }

    // A template replaces the canvas rather than merging into it: merging two templates
    // silently produces a stack nobody designed.
    set({ services, project: slugifyProject(template.id), error: undefined })
  },

  updateService: (id, patch) => {
    set({
      services: get().services.map((service) =>
        service.id === id ? { ...service, ...patch } : service
      )
    })
  },

  removeService: (id) => {
    set({ services: get().services.filter((service) => service.id !== id) })
  },

  clearStack: () => {
    set({ services: [], result: undefined, error: undefined, progress: undefined })
  },

  build: async () => {
    const { project, services, building } = get()
    if (building || services.length === 0) return

    set({ building: true, error: undefined, result: undefined, progress: undefined })

    const stop = window.docknox.stacks.onProgress((progress) => {
      set({ progress })
    })

    const blueprint = { name: project, services: resolveStack(project, services) }
    const result = await window.docknox.stacks.create(blueprint)
    stop()

    if (result.ok) {
      set({ building: false, result: result.value, progress: { phase: 'done' } })
    } else {
      set({ building: false, error: result.error })
    }
  },

  dismissResult: () => {
    set({ result: undefined, error: undefined, progress: undefined })
  }
}))
