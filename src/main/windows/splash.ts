import { join } from 'node:path'
import { BrowserWindow } from 'electron'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { STARTUP_STEPS, type StartupProgress, type StartupStep } from '@shared/types/startup'

/**
 * The splash window and the startup reporter that drives it (§9).
 *
 * The window is created first and torn down the moment the main window is ready to show,
 * so the app never presents two windows at once. It holds the same hardened webPreferences
 * as the main window (§8) and a preload that can only listen for progress.
 */

/**
 * Startup on a warm machine finishes faster than a person can register what appeared.
 * A brief floor keeps the splash from flickering into and out of existence; it is a floor,
 * not a delay — nothing waits on it unless startup already finished.
 */
const MIN_VISIBLE_MS = 800

export function createSplashWindow(devUrl: string | undefined): BrowserWindow {
  const window = new BrowserWindow({
    width: 420,
    height: 340,
    show: false,
    frame: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    center: true,
    // Matches --surface-base so there is no white flash before the document paints.
    backgroundColor: '#0B1220',
    webPreferences: {
      preload: join(__dirname, '../preload/splash.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false
    }
  })

  window.once('ready-to-show', () => {
    window.show()
  })

  if (devUrl !== undefined) {
    void window.loadURL(`${devUrl}/splash.html`)
  } else {
    void window.loadFile(join(__dirname, '../renderer/splash.html'))
  }

  return window
}

/**
 * Reports startup steps to the splash window.
 *
 * Every step is announced as it completes, so the bar reflects work actually done. If the
 * splash is gone — closed early, or never created — reporting is a no-op rather than an
 * error: startup must not depend on its own progress display.
 */
export class StartupReporter {
  #completed = 0
  readonly #shownAtMs: number

  constructor(
    private readonly window: BrowserWindow | undefined,
    private readonly now: () => number = Date.now
  ) {
    this.#shownAtMs = this.now()
  }

  /** Marks a step finished and pushes the new state to the splash. */
  complete(step: StartupStep, options: { failed?: boolean } = {}): void {
    this.#completed = Math.min(this.#completed + 1, STARTUP_STEPS.length)

    const progress: StartupProgress = {
      step,
      completed: this.#completed,
      total: STARTUP_STEPS.length,
      ...(options.failed === true ? { failed: true } : {})
    }

    if (this.window !== undefined && !this.window.isDestroyed()) {
      this.window.webContents.send(IPC_EVENTS.STARTUP_PROGRESS, progress)
    }
  }

  /** How long to keep the splash up so it does not flash past. */
  remainingVisibleMs(): number {
    return Math.max(0, MIN_VISIBLE_MS - (this.now() - this.#shownAtMs))
  }

  close(): void {
    if (this.window !== undefined && !this.window.isDestroyed()) {
      this.window.destroy()
    }
  }
}
