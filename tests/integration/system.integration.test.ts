import { existsSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { ConnectionManager } from '../../src/main/docker/connection'
import { DEFAULT_SOCKET_PATH } from '../../src/main/docker/contexts'
import { systemService } from '../../src/main/docker/system'

/**
 * Integration coverage against a real engine (§11).
 *
 * Strictly read-only: info / version / df create, mutate and remove nothing, so this is
 * safe to run against a developer's primary engine. Anything that touches real resources
 * belongs in a gated suite with a distinct label prefix and its own cleanup.
 *
 * Skipped automatically when no local socket is present, so CI without Docker stays green.
 */
const hasEngine = existsSync(DEFAULT_SOCKET_PATH)

describe.skipIf(!hasEngine)('system service against a live engine', () => {
  const manager = new ConnectionManager()

  beforeAll(async () => {
    await manager.autoConnect()
  })

  it('connects to the local socket', () => {
    const state = manager.getState()
    if (state.status === 'error') {
      throw new Error(`Connection failed: ${state.error.kind} ${state.error.detail ?? ''}`)
    }
    expect(state.status).toBe('connected')
  })

  it('reports engine version', async () => {
    const handle = manager.requireHandle()
    expect(handle.ok).toBe(true)
    if (!handle.ok) return

    const result = await systemService.version(handle.value)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.value.version).toMatch(/^\d+\.\d+/)
    expect(result.value.apiVersion).toMatch(/^\d+\.\d+$/)
  })

  it('reports system info with coherent container counts', async () => {
    const handle = manager.requireHandle()
    if (!handle.ok) return

    const result = await systemService.info(handle.value)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const { containers, cpus, osType } = result.value
    expect(osType).toBe('linux')
    expect(cpus).toBeGreaterThan(0)
    expect(containers.total).toBeGreaterThanOrEqual(
      containers.running + containers.paused + containers.stopped - containers.total
    )
    expect(containers.running).toBeLessThanOrEqual(containers.total)
  })

  it('reports disk usage with non-negative figures', async () => {
    const handle = manager.requireHandle()
    if (!handle.ok) return

    const result = await systemService.diskUsage(handle.value)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    for (const entry of [
      result.value.images,
      result.value.containers,
      result.value.volumes,
      result.value.buildCache
    ]) {
      expect(entry.count).toBeGreaterThanOrEqual(0)
      expect(entry.sizeBytes).toBeGreaterThanOrEqual(0)
      expect(entry.reclaimableBytes).toBeGreaterThanOrEqual(0)
      expect(entry.reclaimableBytes).toBeLessThanOrEqual(entry.sizeBytes)
    }
  })

  it('returns a typed connection error once disconnected, rather than throwing', () => {
    manager.disconnect()
    const handle = manager.requireHandle()

    expect(handle.ok).toBe(false)
    if (handle.ok) return
    expect(handle.error.category).toBe('connection')
  })
})
