/// <reference types="vite/client" />
import type { DocknoxApi } from '@shared/ipc-channels'

declare global {
  interface Window {
    /** The only route from the renderer to the main process (§3). */
    readonly docknox: DocknoxApi
  }
}

export {}
