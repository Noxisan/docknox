import { join } from 'node:path'
import { app, BrowserWindow, shell, session } from 'electron'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { ConnectionState } from '@shared/types/engine'
import { ConnectionManager } from './docker/connection'
import { createContainerService } from './docker/containers'
import { DangerGuard } from './docker/guard/danger-guard'
import { StreamHub } from './streams/hub'
import { registerIpcHandlers, removeAllHandlers } from './ipc'

const isDev = !app.isPackaged
const RENDERER_DEV_URL = process.env['ELECTRON_RENDERER_URL']

const manager = new ConnectionManager()
const guard = new DangerGuard()
const containers = createContainerService(guard)
const hub = new StreamHub()
let mainWindow: BrowserWindow | undefined

/**
 * Content-Security-Policy for the app window (§8).
 *
 * No remote code, no remote fetches. `unsafe-inline` for styles is required by the
 * Tailwind/Vite runtime style injection; scripts get no such exemption. In dev the Vite
 * client needs its websocket back to localhost, so the connect-src is widened there only.
 */
function contentSecurityPolicy(): string {
  const connect = isDev
    ? "connect-src 'self' ws://localhost:* http://localhost:*"
    : "connect-src 'self'"
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    connect,
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    "form-action 'none'"
  ].join('; ')
}

function applySecurityPolicies(): void {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [contentSecurityPolicy()]
      }
    })
  })

  // docknox needs no device access; denying wholesale is simpler than auditing each request.
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false)
  })
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 940,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0B1220', // matches --surface-base so startup has no white flash
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      // The renderer has no legitimate reason to spawn or embed anything.
      webviewTag: false
    }
  })

  window.on('ready-to-show', () => {
    window.show()
  })

  // A closed or reloaded window must leave no stream running behind it (§6).
  const webContentsId = window.webContents.id
  window.webContents.on('destroyed', () => {
    hub.releaseFor(webContentsId)
  })
  window.webContents.on('did-start-navigation', ({ isSameDocument }) => {
    if (!isSameDocument) hub.releaseFor(webContentsId)
  })

  // §8: the app window shows the app. External links go to the user's browser, and any
  // attempt to navigate the window elsewhere is refused.
  window.webContents.setWindowOpenHandler(({ url }) => {
    void openExternal(url)
    return { action: 'deny' }
  })

  window.webContents.on('will-navigate', (event, url) => {
    const isDevServer = RENDERER_DEV_URL !== undefined && url.startsWith(RENDERER_DEV_URL)
    if (!isDevServer) {
      event.preventDefault()
      void openExternal(url)
    }
  })

  window.webContents.on('will-attach-webview', (event) => {
    event.preventDefault()
  })

  if (isDev && RENDERER_DEV_URL !== undefined) {
    void window.loadURL(RENDERER_DEV_URL)
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return window
}

/** Only ever hands http(s) to the shell — never a file:// or custom scheme. */
async function openExternal(url: string): Promise<void> {
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      await shell.openExternal(url)
    }
  } catch {
    // A malformed URL is simply not opened.
  }
}

function broadcastConnectionState(state: ConnectionState): void {
  if (mainWindow !== undefined && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_EVENTS.CONNECTION_CHANGED, state)
  }
}

/**
 * The stream worker follows the connection: it is (re)started against whichever engine is
 * live, and torn down the moment there isn't one, so no stream can outlive its engine.
 */
function syncStreamWorker(state: ConnectionState): void {
  if (state.status === 'connected') {
    hub.start(state.context.transport)
  } else {
    hub.stop()
  }
}

void app.whenReady().then(async () => {
  app.setAppUserModelId('dev.nox.docknox')
  applySecurityPolicies()

  registerIpcHandlers({ manager, containers, guard, hub })
  manager.subscribe(broadcastConnectionState)
  manager.subscribe(syncStreamWorker)

  mainWindow = createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow()
    }
  })

  // Attempt the local socket once at startup. This only ever touches a local unix socket
  // (§7) and degrades to a "not connected" state rather than failing if none is present.
  await manager.autoConnect()
  syncStreamWorker(manager.getState())
  broadcastConnectionState(manager.getState())
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  removeAllHandlers()
  hub.stop()
  manager.disconnect()
})
