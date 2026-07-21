import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { IpcEvent } from '@shared/ipc-channels'
import type { StartupProgress } from '@shared/types/startup'

/**
 * The splash window's bridge (§3, §8).
 *
 * It can receive startup progress and nothing else — no invoke, no Docker, no way back
 * into the main process. A window that only exists to show a logo needs no more authority
 * than that.
 *
 * Every import here is type-only on purpose. A sandboxed preload cannot `require` a
 * relative file, so if this shared a runtime import with the app's bridge, the bundler
 * would hoist that code into a chunk and *both* preloads would fail to load — silently,
 * leaving `window.docknox` undefined and the app blank. The channel name is therefore
 * inlined, with its type pinned to the contract so a rename cannot pass typecheck.
 */
const STARTUP_PROGRESS: Extract<IpcEvent, 'startup:progress'> = 'startup:progress'

const api = {
  onProgress(listener: (progress: StartupProgress) => void): () => void {
    const wrapped = (_event: IpcRendererEvent, progress: StartupProgress): void => {
      listener(progress)
    }
    ipcRenderer.on(STARTUP_PROGRESS, wrapped)
    return () => {
      ipcRenderer.removeListener(STARTUP_PROGRESS, wrapped)
    }
  }
}

export type DocknoxSplashApi = typeof api

contextBridge.exposeInMainWorld('docknoxSplash', api)
