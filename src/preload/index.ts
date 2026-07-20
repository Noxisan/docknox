import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC_CHANNELS, IPC_EVENTS, type DocknoxApi } from '@shared/ipc-channels'
import type { ConnectionState } from '@shared/types/engine'

/**
 * The whitelisted bridge (§3, §8).
 *
 * Only the methods below cross into the renderer. `ipcRenderer` itself is never exposed,
 * and event listeners are wrapped so the renderer receives the payload alone — handing it
 * the `IpcRendererEvent` would leak `sender` and its ports back across the boundary.
 */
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
    diskUsage: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_DISK_USAGE)
  }
}

contextBridge.exposeInMainWorld('docknox', api)
