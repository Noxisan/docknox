import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC_CHANNELS, IPC_EVENTS, type DocknoxApi } from '@shared/ipc-channels'
import type { ConnectionState } from '@shared/types/engine'
import type { ContainerAction } from '@shared/types/container'
import type { StreamFrame, StreamInput, StreamRequest } from '@shared/types/stream'
import type { StackBlueprint, StackProgress } from '@shared/types/stack'
import type { ComposeAction } from '@shared/types/compose'
import type { AppSettings } from '@shared/types/settings'
import type { WindowState } from '@shared/ipc-channels'
import type { DockerError } from '@shared/types/docker-error'
import type { Result } from '@shared/types/result'

/**
 * The whitelisted bridge (§3, §8).
 *
 * Only the methods below cross into the renderer. `ipcRenderer` itself is never exposed,
 * and event listeners are wrapped so the renderer receives the payload alone — handing it
 * the `IpcRendererEvent` would leak `sender` and its ports back across the boundary.
 */

/* ------------------------------------------------------------------- streams */

/**
 * Ports arrive asynchronously and are claimed by subscription id. The port object itself
 * stays in the preload: the renderer only ever sees decoded frames through its callback,
 * so it cannot post to the worker or hold a transferable it was not given.
 */
const pendingPorts = new Map<string, (port: MessagePort) => void>()

ipcRenderer.on(
  IPC_EVENTS.STREAM_PORT,
  (event: IpcRendererEvent, payload: { subscriptionId: string }) => {
    const port = event.ports[0]
    const claim = pendingPorts.get(payload.subscriptionId)
    if (port === undefined || claim === undefined) return
    pendingPorts.delete(payload.subscriptionId)
    claim(port)
  }
)

/**
 * A live subscription. `send` exists because an exec session types back along the same
 * port; every other stream ignores what is posted at it, so holding this is not authority
 * over anything the subscription did not already open.
 */
export interface StreamHandle {
  dispose(): void
  send(input: StreamInput): void
}

async function subscribe(
  request: StreamRequest,
  onFrame: (frame: StreamFrame) => void
): Promise<Result<StreamHandle, DockerError>> {
  const subscriptionId = crypto.randomUUID()

  let port: MessagePort | undefined
  let cancelled = false

  // Registered before the invoke: the port can arrive before the call resolves.
  pendingPorts.set(subscriptionId, (delivered) => {
    if (cancelled) {
      delivered.close()
      return
    }
    port = delivered
    delivered.onmessage = (message: MessageEvent) => {
      onFrame(message.data as StreamFrame)
    }
    delivered.start()
  })

  const result: Result<void, DockerError> = await ipcRenderer.invoke(
    IPC_CHANNELS.STREAMS_SUBSCRIBE,
    {
      subscriptionId,
      request
    }
  )

  if (!result.ok) {
    pendingPorts.delete(subscriptionId)
    return result
  }

  return {
    ok: true,
    value: {
      dispose: () => {
        cancelled = true
        pendingPorts.delete(subscriptionId)
        port?.close()
        port = undefined
        void ipcRenderer.invoke(IPC_CHANNELS.STREAMS_UNSUBSCRIBE, { subscriptionId })
      },
      send: (input: StreamInput) => {
        // Dropped rather than queued when the port has not arrived yet: a keystroke typed
        // before the shell exists belongs nowhere.
        port?.postMessage(input)
      }
    }
  }
}

/* ----------------------------------------------------------------------- api */

const api: DocknoxApi = {
  connection: {
    status: () => ipcRenderer.invoke(IPC_CHANNELS.CONNECTION_STATUS),
    connect: (contextId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.CONNECTION_CONNECT, { contextId }),
    disconnect: () => ipcRenderer.invoke(IPC_CHANNELS.CONNECTION_DISCONNECT),
    listContexts: () => ipcRenderer.invoke(IPC_CHANNELS.CONNECTION_LIST_CONTEXTS),
    onChanged: (listener: (state: ConnectionState) => void) => {
      const wrapped = (_event: IpcRendererEvent, state: ConnectionState): void => {
        listener(state)
      }
      ipcRenderer.on(IPC_EVENTS.CONNECTION_CHANGED, wrapped)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.CONNECTION_CHANGED, wrapped)
      }
    }
  },

  system: {
    info: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_INFO),
    version: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_VERSION),
    diskUsage: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_DISK_USAGE),
    requestPrune: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_REQUEST_PRUNE)
  },

  containers: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.CONTAINERS_LIST),
    inspect: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.CONTAINERS_INSPECT, { id }),
    act: (action: ContainerAction) => ipcRenderer.invoke(IPC_CHANNELS.CONTAINERS_ACT, { action }),
    requestRemove: (input) => ipcRenderer.invoke(IPC_CHANNELS.CONTAINERS_REQUEST_REMOVE, input),
    requestPrune: () => ipcRenderer.invoke(IPC_CHANNELS.CONTAINERS_REQUEST_PRUNE),
    requestKill: (input) => ipcRenderer.invoke(IPC_CHANNELS.CONTAINERS_REQUEST_KILL, input)
  },

  images: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.IMAGES_LIST),
    pull: (reference: string) => ipcRenderer.invoke(IPC_CHANNELS.IMAGES_PULL, { reference }),
    tag: (input) => ipcRenderer.invoke(IPC_CHANNELS.IMAGES_TAG, input),
    history: (input) => ipcRenderer.invoke(IPC_CHANNELS.IMAGES_HISTORY, input),
    onPullProgress: (listener: (progress: { reference: string; ratio: number }) => void) => {
      const wrapped = (
        _event: IpcRendererEvent,
        progress: { reference: string; ratio: number }
      ): void => {
        listener(progress)
      }
      ipcRenderer.on(IPC_EVENTS.IMAGE_PULL_PROGRESS, wrapped)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.IMAGE_PULL_PROGRESS, wrapped)
      }
    },
    requestRemove: (input) => ipcRenderer.invoke(IPC_CHANNELS.IMAGES_REQUEST_REMOVE, input),
    requestPrune: (input) => ipcRenderer.invoke(IPC_CHANNELS.IMAGES_REQUEST_PRUNE, input)
  },

  window: {
    minimize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE),
    toggleMaximize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE),
    state: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_STATE),
    onStateChanged: (listener: (state: WindowState) => void) => {
      const wrapped = (_event: IpcRendererEvent, state: WindowState): void => {
        listener(state)
      }
      ipcRenderer.on(IPC_EVENTS.WINDOW_STATE_CHANGED, wrapped)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.WINDOW_STATE_CHANGED, wrapped)
      }
    }
  },

  settings: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
    update: (patch: Partial<AppSettings>) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch)
  },

  compose: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.COMPOSE_LIST),
    act: (action: ComposeAction) => ipcRenderer.invoke(IPC_CHANNELS.COMPOSE_ACT, { action }),
    requestDown: (input) => ipcRenderer.invoke(IPC_CHANNELS.COMPOSE_REQUEST_DOWN, input)
  },

  networks: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.NETWORKS_LIST),
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.NETWORKS_CREATE, input),
    connect: (input) => ipcRenderer.invoke(IPC_CHANNELS.NETWORKS_CONNECT, input),
    disconnect: (input) => ipcRenderer.invoke(IPC_CHANNELS.NETWORKS_DISCONNECT, input),
    requestRemove: (input) => ipcRenderer.invoke(IPC_CHANNELS.NETWORKS_REQUEST_REMOVE, input),
    requestPrune: () => ipcRenderer.invoke(IPC_CHANNELS.NETWORKS_REQUEST_PRUNE)
  },

  volumes: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.VOLUMES_LIST),
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.VOLUMES_CREATE, input),
    requestRemove: (input) => ipcRenderer.invoke(IPC_CHANNELS.VOLUMES_REQUEST_REMOVE, input),
    requestPrune: (input) => ipcRenderer.invoke(IPC_CHANNELS.VOLUMES_REQUEST_PRUNE, input)
  },

  stacks: {
    create: (blueprint: StackBlueprint) =>
      ipcRenderer.invoke(IPC_CHANNELS.STACKS_CREATE, { blueprint }),
    onProgress: (listener: (progress: StackProgress) => void) => {
      const wrapped = (_event: IpcRendererEvent, progress: StackProgress): void => {
        listener(progress)
      }
      ipcRenderer.on(IPC_EVENTS.STACK_PROGRESS, wrapped)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.STACK_PROGRESS, wrapped)
      }
    }
  },

  hub: {
    search: (query: string) => ipcRenderer.invoke(IPC_CHANNELS.HUB_SEARCH, { query })
  },

  danger: {
    confirm: (token: string) => ipcRenderer.invoke(IPC_CHANNELS.DANGER_CONFIRM, { token }),
    cancel: (token: string) => ipcRenderer.invoke(IPC_CHANNELS.DANGER_CANCEL, { token })
  },

  streams: { subscribe }
}

contextBridge.exposeInMainWorld('docknox', api)
