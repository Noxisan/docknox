/// <reference types="vite/client" />
import type { DocknoxApi } from '@shared/ipc-channels'
import type { DocknoxSplashApi } from '../../preload/splash'

declare global {
  interface Window {
    /** The only route from the renderer to the main process (§3). */
    readonly docknox: DocknoxApi
    /** Present in the splash window only: startup progress, and nothing else. */
    readonly docknoxSplash: DocknoxSplashApi
  }
}

export {}
