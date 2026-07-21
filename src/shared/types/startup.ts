/**
 * Startup progress reported from main to the splash window.
 *
 * The steps are the real ones the main process works through, in order, so the bar
 * measures actual progress rather than animating on a timer.
 */
export const STARTUP_STEPS = [
  /** Content-Security-Policy and permission handlers installed. */
  'security',
  /** Validated IPC channels registered. */
  'ipc',
  /** The main window built (still hidden). */
  'window',
  /** Docker contexts discovered and the local socket tried. */
  'engine',
  /** The stream worker forked and pointed at the engine. */
  'streams',
  /** The renderer document finished loading. */
  'interface'
] as const

export type StartupStep = (typeof STARTUP_STEPS)[number]

export interface StartupProgress {
  readonly step: StartupStep
  /** How many steps are finished, including this one. */
  readonly completed: number
  readonly total: number
  /**
   * Set when a step could not complete. Startup continues regardless — a missing engine
   * is a state the app shows, never a reason to fail to start (§5).
   */
  readonly failed?: boolean
}
