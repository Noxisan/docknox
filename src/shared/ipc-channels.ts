import type { DockerError } from './types/docker-error'
import type { ConnectionState, EngineContext } from './types/engine'
import type { Result } from './types/result'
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
  SYSTEM_DISK_USAGE: 'system:disk-usage'
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]

/** Main → renderer pushes. Kept separate so they can never be `invoke`d. */
export const IPC_EVENTS = {
  CONNECTION_CHANGED: 'connection:changed'
} as const

export type IpcEvent = (typeof IPC_EVENTS)[keyof typeof IPC_EVENTS]

export interface IpcResponseMap {
  'connection:status': ConnectionState
  'connection:connect': Result<ConnectionState, DockerError>
  'connection:disconnect': ConnectionState
  'connection:list-contexts': readonly EngineContext[]
  'system:info': Result<SystemInfo, DockerError>
  'system:version': Result<EngineVersion, DockerError>
  'system:disk-usage': Result<DiskUsage, DockerError>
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
  }
}
