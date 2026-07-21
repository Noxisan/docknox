import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createSettingsStore } from '../../src/main/services/settings'
import { DEFAULT_SETTINGS } from '../../src/shared/types/settings'

/**
 * Persisted preferences (§11).
 *
 * Settings are read before anything else on start, so the failure that matters is not
 * "the value was wrong" but "the app would not open". Every case here is about degrading
 * to defaults instead of throwing.
 */

const directories: string[] = []

function temporaryDir(): string {
  const path = mkdtempSync(join(tmpdir(), 'docknox-settings-'))
  directories.push(path)
  return path
}

afterEach(() => {
  directories.length = 0
})

describe('createSettingsStore', () => {
  it('starts from defaults when nothing has been saved', () => {
    expect(createSettingsStore(temporaryDir()).get()).toEqual(DEFAULT_SETTINGS)
  })

  it('follows the desktop by default, for both appearance and language', () => {
    // The only defaults that are right for every user, whatever their system is set to.
    expect(DEFAULT_SETTINGS).toEqual({ theme: 'system', language: 'system' })
  })

  it('persists a language choice independently of the theme', () => {
    const directory = temporaryDir()
    const store = createSettingsStore(directory)

    store.update({ theme: 'dark' })
    // Updating one preference must not reset the other.
    expect(store.update({ language: 'de' })).toEqual({ theme: 'dark', language: 'de' })
    expect(createSettingsStore(directory).get()).toEqual({ theme: 'dark', language: 'de' })
  })

  it('ignores an unsupported language', () => {
    const store = createSettingsStore(temporaryDir())

    expect(store.update({ language: 'fr' } as never).language).toBe('system')
  })

  it('persists an update to disk', () => {
    const directory = temporaryDir()
    const store = createSettingsStore(directory)

    expect(store.update({ theme: 'light' })).toEqual({ theme: 'light', language: 'system' })
    expect(JSON.parse(readFileSync(join(directory, 'settings.json'), 'utf8'))).toEqual({
      theme: 'light',
      language: 'system'
    })
  })

  it('reads a saved preference back on the next start', () => {
    const directory = temporaryDir()
    createSettingsStore(directory).update({ theme: 'dark' })

    expect(createSettingsStore(directory).get()).toEqual({ theme: 'dark', language: 'system' })
  })

  it('treats an undefined value as unchanged rather than a reset', () => {
    const store = createSettingsStore(temporaryDir())
    store.update({ theme: 'dark' })

    expect(store.update({ theme: undefined }).theme).toBe('dark')
  })

  it('ignores an invalid value instead of storing it', () => {
    const store = createSettingsStore(temporaryDir())

    expect(store.update({ theme: 'neon' } as never).theme).toBe('system')
  })

  it('falls back to defaults when the file is corrupt', () => {
    const directory = temporaryDir()
    writeFileSync(join(directory, 'settings.json'), '{ not json', 'utf8')

    // A hand-edited or half-written file must not stop the app from starting.
    expect(createSettingsStore(directory).get()).toEqual(DEFAULT_SETTINGS)
  })

  it('falls back to defaults when the file holds an unknown shape', () => {
    const directory = temporaryDir()
    writeFileSync(join(directory, 'settings.json'), '{"theme":"chartreuse"}', 'utf8')

    expect(createSettingsStore(directory).get()).toEqual(DEFAULT_SETTINGS)
  })

  it('rejects unknown keys rather than carrying them forward', () => {
    const directory = temporaryDir()
    writeFileSync(
      join(directory, 'settings.json'),
      '{"theme":"dark","dockerSocket":"/evil"}',
      'utf8'
    )

    expect(createSettingsStore(directory).get()).toEqual(DEFAULT_SETTINGS)
  })

  it('keeps working in memory when the directory cannot be written', () => {
    const directory = temporaryDir()
    const readOnly = join(directory, 'locked')
    mkdirSync(readOnly)
    chmodSync(readOnly, 0o500)

    const store = createSettingsStore(readOnly)

    // The choice does not survive a restart, but the session must not break over it.
    expect(store.update({ theme: 'light' }).theme).toBe('light')
    chmodSync(readOnly, 0o700)
  })
})
