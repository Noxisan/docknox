import type { ContainerHealth, ContainerState, PortMapping } from './container'

/**
 * Compose project view models (§1 — a project is a first-class grouping).
 *
 * docknox discovers projects from the labels Compose writes onto containers, networks and
 * volumes, rather than by reading compose files off disk. That means a project shows up
 * whether it was started by the compose CLI or built by the wizard, and what is shown is
 * always what the engine currently has — never a file that may no longer match reality.
 */

export interface ComposeService {
  /** The `com.docker.compose.service` label: the name inside the project. */
  readonly name: string
  readonly containerId: string
  readonly containerName: string
  readonly image: string
  readonly state: ContainerState
  readonly health: ContainerHealth
  readonly ports: readonly PortMapping[]
  readonly createdAtMs: number
}

export interface ComposeProject {
  readonly name: string
  readonly services: readonly ComposeService[]
  readonly running: number
  readonly total: number
  /** Oldest container in the project — when this project first came up. */
  readonly createdAtMs: number
  /** Networks labelled for this project, which a `down` would also remove. */
  readonly networks: readonly string[]
  /** Volumes labelled for this project, and whether anything still mounts them. */
  readonly volumes: readonly ComposeVolumeRef[]
}

export interface ComposeVolumeRef {
  readonly name: string
  readonly inUse: boolean
}

/** Run-state changes across a whole project. None of these lose data (§7). */
export type ComposeActionKind = 'start' | 'stop' | 'restart'

export interface ComposeAction {
  readonly kind: ComposeActionKind
  readonly project: string
}
