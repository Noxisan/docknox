import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { DEFAULT_SETTINGS, type AppSettings } from '@shared/types/settings'

/**
 * Persisted user preferences (§3 — main owns storage).
 *
 * Backed by a JSON file rather than SQLite. The architecture names better-sqlite3, but it
 * is listed as a default to confirm before adding, and it is a native module that has to
 * be rebuilt against Electron's ABI. A handful of scalar preferences does not justify that
 * — and the interface here is narrow enough that swapping the backing store later touches
 * this file alone.
 *
 * Nothing sensitive goes in here. Connection credentials and TLS material need an
 * encrypted store and are explicitly out of scope for this file (§8).
 */

const settingsSchema = z.strictObject({
  theme: z.enum(['system', 'light', 'dark']),
  language: z.enum(['system', 'en', 'de'])
})

export interface SettingsStore {
  get(): AppSettings
  /**
   * Merges a partial update, persists it, and returns the result. Keys are optional and
   * may arrive explicitly undefined from schema parsing, which means "leave this alone".
   */
  update(patch: { [K in keyof AppSettings]?: AppSettings[K] | undefined }): AppSettings
}

/**
 * Writes through a temporary file and renames it into place.
 *
 * A crash or a full disk part-way through a plain write leaves a truncated file, and the
 * next start would find corrupt settings. Rename is atomic on the same filesystem, so the
 * file on disk is always either the old contents or the new ones.
 */
function writeAtomic(path: string, contents: string): void {
  const temporary = `${path}.tmp`
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(temporary, contents, 'utf8')
  renameSync(temporary, path)
}

export function createSettingsStore(directory: string): SettingsStore {
  const path = join(directory, 'settings.json')

  function read(): AppSettings {
    try {
      const parsed = settingsSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')))
      // A file written by a newer version, or edited by hand into something invalid, falls
      // back to defaults rather than refusing to start. Preferences are not worth a crash.
      return parsed.success ? parsed.data : DEFAULT_SETTINGS
    } catch {
      // Missing file on first run is the normal case, not an error.
      return DEFAULT_SETTINGS
    }
  }

  let current = read()

  return {
    get: () => current,

    update: (patch) => {
      // Undefined values are dropped rather than overwriting a stored preference with
      // nothing: `{ theme: undefined }` means "unchanged", not "reset".
      const changes = Object.fromEntries(
        Object.entries(patch).filter(([, value]) => value !== undefined)
      )
      const next = settingsSchema.safeParse({ ...current, ...changes })
      if (!next.success) return current

      current = next.data
      try {
        writeAtomic(path, `${JSON.stringify(current, null, 2)}\n`)
      } catch {
        // An unwritable settings directory must not break the session; the choice simply
        // does not survive a restart, and the app keeps working.
      }
      return current
    }
  }
}
