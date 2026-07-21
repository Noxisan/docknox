import { describe, expect, it, vi } from 'vitest'
import { NOT_FOUND_EXIT_CODE, selectShell } from '../../src/main/streams/exec'

/**
 * Shell selection (§11).
 *
 * These tests encode what a live engine actually does, which is not what the obvious
 * implementation assumes. Starting an exec whose binary is missing *succeeds*; the failure
 * only appears afterwards as `Running: false, ExitCode: 127`. An earlier version of this
 * code caught a rejection that never comes, and its tests passed because the fake threw —
 * the fixtures here mirror exit codes, which is the signal the engine really gives.
 */

/** What a probe returns for a shell the image does not ship. */
const absent = async (): Promise<number> => NOT_FOUND_EXIT_CODE

/** 126 is "found but not executable", the other way an image says no. */
const notExecutable = async (): Promise<number> => 126

describe('selectShell', () => {
  it('takes the first candidate that exits cleanly', async () => {
    const probe = vi.fn(async () => 0)

    expect(await selectShell(['/bin/bash', '/bin/sh'], probe)).toBe('/bin/bash')
    // No point asking about sh once bash has answered.
    expect(probe).toHaveBeenCalledTimes(1)
  })

  it('skips a shell the image does not ship', async () => {
    const probe = vi.fn(async (shell: string) => (shell === '/bin/bash' ? NOT_FOUND_EXIT_CODE : 0))

    // An Alpine image has no bash, and the operator should never have to know that.
    expect(await selectShell(['/bin/bash', '/bin/sh'], probe)).toBe('/bin/sh')
  })

  it('skips a shell that exists but will not run', async () => {
    const probe = vi.fn(async (shell: string) => (shell === '/bin/bash' ? 126 : 0))

    expect(await selectShell(['/bin/bash', '/bin/sh'], probe)).toBe('/bin/sh')
  })

  it('keeps going past several unusable candidates', async () => {
    const probe = vi.fn(async (shell: string) => (shell === '/bin/ash' ? 0 : NOT_FOUND_EXIT_CODE))

    expect(await selectShell(['/bin/bash', '/bin/sh', '/bin/ash'], probe)).toBe('/bin/ash')
  })

  it('refuses when no candidate is usable', async () => {
    // A distroless image genuinely has no shell, and that is what the user must be told —
    // rather than being handed a terminal that looks connected and does nothing.
    await expect(selectShell(['/bin/bash', '/bin/sh'], absent)).rejects.toThrow(/\/bin\/sh/)
    await expect(selectShell(['/bin/bash'], notExecutable)).rejects.toThrow()
  })

  it('treats a probe that cannot run as a no, not a crash', async () => {
    const probe = vi.fn(async (shell: string) => {
      if (shell === '/bin/bash') throw new Error('exec refused')
      return 0
    })

    expect(await selectShell(['/bin/bash', '/bin/sh'], probe)).toBe('/bin/sh')
  })

  it('treats an unreadable exit code as a no', async () => {
    // Undefined is not zero: without a code there is no evidence the shell works.
    const probe = vi.fn(async (shell: string) => (shell === '/bin/bash' ? undefined : 0))

    expect(await selectShell(['/bin/bash', '/bin/sh'], probe)).toBe('/bin/sh')
  })

  it('refuses an empty candidate list rather than resolving to nothing', async () => {
    await expect(selectShell([], vi.fn())).rejects.toThrow()
  })

  it('probes strictly in the order given', async () => {
    const seen: string[] = []
    const probe = vi.fn(async (shell: string) => {
      seen.push(shell)
      return NOT_FOUND_EXIT_CODE
    })

    await expect(selectShell(['/a', '/b', '/c'], probe)).rejects.toThrow()
    expect(seen).toEqual(['/a', '/b', '/c'])
  })
})
