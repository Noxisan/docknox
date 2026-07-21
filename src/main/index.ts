import { join } from 'node:path'
import { app, BrowserWindow, shell, session } from 'electron'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { ConnectionState } from '@shared/types/engine'
import { ConnectionManager } from './docker/connection'
import { createContainerService } from './docker/containers'
import { createImageService } from './docker/images'
import { createStackService } from './docker/stacks'
import { createComposeService } from './docker/compose'
import { createNetworkService } from './docker/networks'
import { createVolumeService } from './docker/volumes'
import { DangerGuard } from './docker/guard/danger-guard'
import { createSettingsStore } from './services/settings'
import { StreamHub } from './streams/hub'
import { registerIpcHandlers, removeAllHandlers } from './ipc'
import { createSplashWindow, StartupReporter } from './windows/splash'
import { contentSecurityPolicy } from './security/csp'

const isDev = !app.isPackaged
const RENDERER_DEV_URL = process.env['ELECTRON_RENDERER_URL']

const manager = new ConnectionManager()
const guard = new DangerGuard()
const containers = createContainerService(guard)
const images = createImageService(guard)
const compose = createComposeService(guard)
const networks = createNetworkService(guard)
const volumes = createVolumeService(guard)
const stacks = createStackService()
const hub = new StreamHub()
const settings = createSettingsStore(app.getPath('userData'))
let mainWindow: BrowserWindow | undefined

function applySecurityPolicies(): void {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [contentSecurityPolicy({ isDev })]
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
    // docknox draws its own title bar, so the OS frame would be a second, mismatched one.
    frame: false,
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

  // Deliberately not shown on `ready-to-show`: the splash owns the screen until startup
  // has actually finished, and `revealMainWindow` hands over exactly once.

  // The title bar draws the maximise glyph from this, and the window can also be
  // maximised by the desktop itself — a double-click on the drag region, a tiling shortcut
  // — so the state is pushed rather than only answered on request.
  const reportWindowState = (): void => {
    if (!window.isDestroyed()) {
      window.webContents.send(IPC_EVENTS.WINDOW_STATE_CHANGED, { maximized: window.isMaximized() })
    }
  }
  window.on('maximize', reportWindowState)
  window.on('unmaximize', reportWindowState)

  // The renderer subscribes to connection changes as it mounts, which can be after the
  // engine handshake already finished. Re-stating the current state once the document has
  // loaded means a reload — or a slow start — never leaves the UI showing a stale engine.
  window.webContents.on('did-finish-load', () => {
    broadcastConnectionState(manager.getState())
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

/** Resolves when the renderer has loaded, or gives up so a stalled load cannot hide the app. */
function rendererLoaded(window: BrowserWindow, timeoutMs = 10_000): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.webContents.isLoading() === false) {
      resolve(true)
      return
    }

    const timer = setTimeout(() => {
      resolve(false)
    }, timeoutMs)

    const settle = (loaded: boolean) => () => {
      clearTimeout(timer)
      resolve(loaded)
    }

    window.webContents.once('did-finish-load', settle(true))
    window.webContents.once('did-fail-load', settle(false))
    window.once('closed', settle(false))
  })
}

function wait(ms: number): Promise<void> {
  return ms <= 0 ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, ms))
}

/** Hands the screen from the splash to the app. Safe to call more than once. */
function revealMainWindow(startup: StartupReporter): void {
  startup.close()
  if (mainWindow !== undefined && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
    mainWindow.show()
  }
}

void app.whenReady().then(async () => {
  app.setAppUserModelId('dev.nox.docknox')

  // The splash goes up before any of the slow work so there is something on screen from
  // the first moment, and it reports each step as it lands rather than animating a guess.
  const splash = createSplashWindow(isDev ? RENDERER_DEV_URL : undefined)
  const startup = new StartupReporter(splash)

  try {
    applySecurityPolicies()
    startup.complete('security')

    registerIpcHandlers({
      manager,
      containers,
      images,
      compose,
      networks,
      volumes,
      settings,
      stacks,
      guard,
      hub
    })
    manager.subscribe(broadcastConnectionState)
    manager.subscribe(syncStreamWorker)
    startup.complete('ipc')

    mainWindow = createWindow()
    // Started before the engine work so the renderer loads in parallel with the handshake.
    const loading = rendererLoaded(mainWindow)
    startup.complete('window')

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createWindow()
        mainWindow.show()
      }
    })

    // Attempt the local socket once at startup. This only ever touches a local unix socket
    // (§7) and degrades to a "not connected" state rather than failing if none is present.
    const state = await manager.autoConnect()
    startup.complete('engine', { failed: state.status !== 'connected' })

    syncStreamWorker(manager.getState())
    startup.complete('streams')
    broadcastConnectionState(manager.getState())

    const loaded = await loading
    startup.complete('interface', { failed: !loaded })

    await wait(startup.remainingVisibleMs())
  } finally {
    // Whatever happened above, the app must end up on screen: a failed step is a state to
    // show, never a reason to leave the user looking at a splash (§5).
    revealMainWindow(startup)
  }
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
