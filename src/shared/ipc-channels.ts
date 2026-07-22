import type { ContainerAction, ContainerDetail, ContainerSummary } from './types/container'
import type {
  ImageHistoryLayer,
  ImagePruneScope,
  ImageSummary,
  ImageTagRequest
} from './types/image'
import type { HubImage } from './types/hub'
import type { VolumeCreateRequest, VolumePruneScope, VolumeSummary } from './types/volume'
import type {
  NetworkConnectionRequest,
  NetworkCreateRequest,
  NetworkSummary
} from './types/network'
import type { ComposeAction, ComposeProject } from './types/compose'
import type { AppSettings } from './types/settings'
import type { StackBlueprint, StackProgress, StackResult } from './types/stack'
import type { DangerOutcome, DangerPlan, GuardError } from './types/danger'
import type { DockerError } from './types/docker-error'
import type { ConnectionState, EngineContext } from './types/engine'
import type { Result } from './types/result'
import type { StreamFrame, StreamInput, StreamRequest } from './types/stream'
import type { DiskUsage, EngineVersion, SystemInfo } from './types/system'

/**
 * Channel names and boundary types — deliberately free of runtime dependencies.
 *
 * The preload bundle imports only this module, so the sandboxed bridge stays tiny and
 * pulls in no validation library. Schemas live alongside in `ipc-contract.ts`, which only
 * the main process loads.
 */

export const IPC_CHANNELS = {
  CONNECTION_STATUS: 'connection:status',
  CONNECTION_CONNECT: 'connection:connect',
  CONNECTION_DISCONNECT: 'connection:disconnect',
  CONNECTION_LIST_CONTEXTS: 'connection:list-contexts',

  SYSTEM_INFO: 'system:info',
  SYSTEM_VERSION: 'system:version',
  SYSTEM_DISK_USAGE: 'system:disk-usage',
  /** The global sweep: one plan, enumerated across containers, images and networks (§7). */
  SYSTEM_REQUEST_PRUNE: 'system:request-prune',

  CONTAINERS_LIST: 'containers:list',
  CONTAINERS_INSPECT: 'containers:inspect',
  /** Non-destructive lifecycle only. Removal and kill are not reachable here (§7). */
  CONTAINERS_ACT: 'containers:act',
  CONTAINERS_REQUEST_REMOVE: 'containers:request-remove',
  CONTAINERS_REQUEST_PRUNE: 'containers:request-prune',
  CONTAINERS_REQUEST_KILL: 'containers:request-kill',

  IMAGES_LIST: 'images:list',
  /** Reaches a registry, so it only ever runs on an explicit reference (§7, §8). */
  IMAGES_PULL: 'images:pull',
  IMAGES_TAG: 'images:tag',
  IMAGES_HISTORY: 'images:history',
  IMAGES_REQUEST_REMOVE: 'images:request-remove',
  IMAGES_REQUEST_PRUNE: 'images:request-prune',

  /** Window controls, since the app draws its own title bar rather than using the OS one. */
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_TOGGLE_MAXIMIZE: 'window:toggle-maximize',
  WINDOW_CLOSE: 'window:close',
  WINDOW_STATE: 'window:state',

  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',

  COMPOSE_LIST: 'compose:list',
  /** Run-state only: start, stop, restart. Taking a project down is not reachable here (§7). */
  COMPOSE_ACT: 'compose:act',
  COMPOSE_REQUEST_DOWN: 'compose:request-down',

  NETWORKS_LIST: 'networks:list',
  NETWORKS_REQUEST_REMOVE: 'networks:request-remove',
  NETWORKS_CREATE: 'networks:create',
  NETWORKS_CONNECT: 'networks:connect',
  NETWORKS_DISCONNECT: 'networks:disconnect',
  NETWORKS_REQUEST_PRUNE: 'networks:request-prune',

  VOLUMES_LIST: 'volumes:list',
  VOLUMES_CREATE: 'volumes:create',
  VOLUMES_REQUEST_REMOVE: 'volumes:request-remove',
  VOLUMES_REQUEST_PRUNE: 'volumes:request-prune',

  /** Builds a reviewed blueprint into running containers (§7 — explicit intent, no guard). */
  STACKS_CREATE: 'stacks:create',
  /** The only outbound network call in the app, and only on an explicit query (§8). */
  HUB_SEARCH: 'hub:search',

  /** The only way a destructive operation ever executes. */
  DANGER_CONFIRM: 'danger:confirm',
  DANGER_CANCEL: 'danger:cancel',

  STREAMS_SUBSCRIBE: 'streams:subscribe',
  STREAMS_UNSUBSCRIBE: 'streams:unsubscribe'
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]

/** Main → renderer pushes. Kept separate so they can never be `invoke`d. */
export const IPC_EVENTS = {
  CONNECTION_CHANGED: 'connection:changed',
  /** Carries a transferred MessagePort for one subscription. */
  STREAM_PORT: 'streams:port',
  /** The window was maximised or restored, so the control can show the right glyph. */
  WINDOW_STATE_CHANGED: 'window:state-changed',
  /** Startup progress, sent to the splash window only. */
  STARTUP_PROGRESS: 'startup:progress',
  /** Pull and creation progress while the wizard builds a stack. */
  STACK_PROGRESS: 'stacks:progress',
  /** Layer progress while an image is pulled from the images page. */
  IMAGE_PULL_PROGRESS: 'images:pull-progress'
} as const

export type IpcEvent = (typeof IPC_EVENTS)[keyof typeof IPC_EVENTS]

/** What `streams.subscribe` resolves to: a way to stop, and a way to type back. */
export interface StreamSubscription {
  dispose(): void
  send(input: StreamInput): void
}

/** What the title bar needs to know about the window it is drawing. */
export interface WindowState {
  readonly maximized: boolean
}

export interface IpcResponseMap {
  'connection:status': ConnectionState
  'connection:connect': Result<ConnectionState, DockerError>
  'connection:disconnect': ConnectionState
  'connection:list-contexts': readonly EngineContext[]

  'system:info': Result<SystemInfo, DockerError>
  'system:version': Result<EngineVersion, DockerError>
  'system:disk-usage': Result<DiskUsage, DockerError>
  'system:request-prune': Result<DangerPlan, DockerError>

  'containers:list': Result<readonly ContainerSummary[], DockerError>
  'containers:inspect': Result<ContainerDetail, DockerError>
  'containers:act': Result<void, DockerError>
  'containers:request-remove': Result<DangerPlan, DockerError>
  'containers:request-prune': Result<DangerPlan, DockerError>
  'containers:request-kill': Result<DangerPlan, DockerError>

  'images:list': Result<readonly ImageSummary[], DockerError>
  'images:pull': Result<void, DockerError>
  'images:tag': Result<void, DockerError>
  'images:history': Result<readonly ImageHistoryLayer[], DockerError>
  'images:request-remove': Result<DangerPlan, DockerError>
  'images:request-prune': Result<DangerPlan, DockerError>

  'window:minimize': void
  'window:toggle-maximize': void
  'window:close': void
  'window:state': WindowState

  'settings:get': AppSettings
  'settings:update': AppSettings

  'compose:list': Result<readonly ComposeProject[], DockerError>
  'compose:act': Result<void, DockerError>
  'compose:request-down': Result<DangerPlan, DockerError>

  'networks:list': Result<readonly NetworkSummary[], DockerError>
  'networks:create': Result<NetworkSummary, DockerError>
  'networks:connect': Result<void, DockerError>
  'networks:disconnect': Result<void, DockerError>
  'networks:request-remove': Result<DangerPlan, DockerError>
  'networks:request-prune': Result<DangerPlan, DockerError>

  'volumes:list': Result<readonly VolumeSummary[], DockerError>
  'volumes:create': Result<VolumeSummary, DockerError>
  'volumes:request-remove': Result<DangerPlan, DockerError>
  'volumes:request-prune': Result<DangerPlan, DockerError>

  'stacks:create': Result<StackResult, DockerError>
  'hub:search': Result<readonly HubImage[], DockerError>

  'danger:confirm': Result<DangerOutcome, GuardError | DockerError>
  'danger:cancel': void

  'streams:subscribe': Result<void, DockerError>
  'streams:unsubscribe': void
}

export type IpcResponse<C extends IpcChannel> = IpcResponseMap[C]

/**
 * The exact surface exposed on `window.docknox` by the preload bridge (§3).
 * The renderer is typed against this and has no other route to the main process.
 */
export interface DocknoxApi {
  readonly connection: {
    status(): Promise<ConnectionState>
    connect(contextId: string): Promise<Result<ConnectionState, DockerError>>
    disconnect(): Promise<ConnectionState>
    listContexts(): Promise<readonly EngineContext[]>
    /** Subscribes to connection changes; returns an unsubscribe function. */
    onChanged(listener: (state: ConnectionState) => void): () => void
  }
  readonly system: {
    info(): Promise<Result<SystemInfo, DockerError>>
    version(): Promise<Result<EngineVersion, DockerError>>
    diskUsage(): Promise<Result<DiskUsage, DockerError>>
    /** Asks for a sweep plan. Volumes are never part of it (§7). */
    requestPrune(): Promise<Result<DangerPlan, DockerError>>
  }
  readonly containers: {
    list(): Promise<Result<readonly ContainerSummary[], DockerError>>
    inspect(id: string): Promise<Result<ContainerDetail, DockerError>>
    act(action: ContainerAction): Promise<Result<void, DockerError>>
    /**
     * Asks for permission to remove. Returns a plan to show the user — nothing is
     * removed until the plan's token is confirmed (§7).
     */
    requestRemove(input: {
      ids: readonly string[]
      force: boolean
      removeVolumes: boolean
    }): Promise<Result<DangerPlan, DockerError>>
    /** Asks for a plan removing every stopped container, enumerated by name (§7). */
    requestPrune(): Promise<Result<DangerPlan, DockerError>>
    requestKill(input: { ids: readonly string[] }): Promise<Result<DangerPlan, DockerError>>
  }
  readonly images: {
    list(): Promise<Result<readonly ImageSummary[], DockerError>>
    /** Pulls a reference, resolving when the engine has it or the pull failed. */
    pull(reference: string): Promise<Result<void, DockerError>>
    /** Adds a tag to an existing image. Non-destructive, so no guard. */
    tag(input: ImageTagRequest): Promise<Result<void, DockerError>>
    /** The image's build history, newest layer first. Read-only. */
    history(input: { imageId: string }): Promise<Result<readonly ImageHistoryLayer[], DockerError>>
    /** Layer progress (0–1) for the running pull; returns an unsubscribe function. */
    onPullProgress(listener: (progress: { reference: string; ratio: number }) => void): () => void
    /** Asks for permission to remove; nothing is deleted until the plan is confirmed (§7). */
    requestRemove(input: {
      ids: readonly string[]
      force: boolean
    }): Promise<Result<DangerPlan, DockerError>>
    /** Asks for a prune plan, which enumerates every image it would delete. */
    requestPrune(input: { scope: ImagePruneScope }): Promise<Result<DangerPlan, DockerError>>
  }
  readonly window: {
    minimize(): Promise<void>
    toggleMaximize(): Promise<void>
    close(): Promise<void>
    state(): Promise<WindowState>
    /** Fires when the window is maximised or restored; returns an unsubscribe function. */
    onStateChanged(listener: (state: WindowState) => void): () => void
  }
  readonly settings: {
    get(): Promise<AppSettings>
    /** Merges a partial update and returns the stored result. */
    update(patch: Partial<AppSettings>): Promise<AppSettings>
  }
  readonly compose: {
    list(): Promise<Result<readonly ComposeProject[], DockerError>>
    act(action: ComposeAction): Promise<Result<void, DockerError>>
    /** Asks for a plan enumerating every container, network and volume that would go. */
    requestDown(input: {
      project: string
      removeVolumes: boolean
    }): Promise<Result<DangerPlan, DockerError>>
  }
  readonly networks: {
    list(): Promise<Result<readonly NetworkSummary[], DockerError>>
    /** Creates a network. Non-destructive, so it needs no guard. */
    create(input: NetworkCreateRequest): Promise<Result<NetworkSummary, DockerError>>
    /** Attaches a container to a network. Reversible, so no guard. */
    connect(input: NetworkConnectionRequest): Promise<Result<void, DockerError>>
    /** Detaches a container from a network. Reversible, so no guard. */
    disconnect(input: NetworkConnectionRequest): Promise<Result<void, DockerError>>
    /** Asks for permission to remove; the plan names what would be disconnected (§7). */
    requestRemove(input: { ids: readonly string[] }): Promise<Result<DangerPlan, DockerError>>
    requestPrune(): Promise<Result<DangerPlan, DockerError>>
  }
  readonly volumes: {
    list(): Promise<Result<readonly VolumeSummary[], DockerError>>
    /** Creates a named volume. Non-destructive, so it needs no guard. */
    create(input: VolumeCreateRequest): Promise<Result<VolumeSummary, DockerError>>
    /** Asks for permission to remove; a volume's data has no other copy (§7). */
    requestRemove(input: { names: readonly string[] }): Promise<Result<DangerPlan, DockerError>>
    requestPrune(input: { scope: VolumePruneScope }): Promise<Result<DangerPlan, DockerError>>
  }
  readonly stacks: {
    /**
     * Creates and starts the blueprint. Resolves when every service is running, or with
     * the first failure — whatever was already created stays and is reported.
     */
    create(blueprint: StackBlueprint): Promise<Result<StackResult, DockerError>>
    /** Progress while a build runs; returns an unsubscribe function. */
    onProgress(listener: (progress: StackProgress) => void): () => void
  }
  readonly hub: {
    /** Searches Docker Hub. The query leaves the machine; nothing else does. */
    search(query: string): Promise<Result<readonly HubImage[], DockerError>>
  }
  readonly danger: {
    confirm(token: string): Promise<Result<DangerOutcome, GuardError | DockerError>>
    cancel(token: string): Promise<void>
  }
  readonly streams: {
    /**
     * Opens a stream and delivers frames to `onFrame`. Resolves to a handle that must be
     * disposed when the view goes away (§6). `send` only reaches an exec session; every
     * other stream ignores it.
     */
    subscribe(
      request: StreamRequest,
      onFrame: (frame: StreamFrame) => void
    ): Promise<Result<StreamSubscription, DockerError>>
  }
}
