import { BrowserWindow } from 'electron'
import { IPC_CHANNELS } from '@shared/ipc-contract'
import { registerHandler } from './register'

/**
 * Window controls (§8).
 *
 * docknox draws its own title bar, so the three buttons every desktop window needs have to
 * be routed back to the main process. Each handler acts on the window the request came
 * from rather than a remembered reference: the renderer can only ever move its own window,
 * never reach across to another.
 */
export function registerWindowHandlers(): void {
  registerHandler(IPC_CHANNELS.WINDOW_MINIMIZE, (_payload, event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })

  registerHandler(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE, (_payload, event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (window === null) return
    if (window.isMaximized()) window.unmaximize()
    else window.maximize()
  })

  registerHandler(IPC_CHANNELS.WINDOW_CLOSE, (_payload, event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })

  registerHandler(IPC_CHANNELS.WINDOW_STATE, (_payload, event) => ({
    maximized: BrowserWindow.fromWebContents(event.sender)?.isMaximized() ?? false
  }))
}
