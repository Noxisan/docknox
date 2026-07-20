import { describe, expect, it } from 'vitest'
import {
  mapDiskUsage,
  mapInfo,
  mapVersion,
  type RawDf,
  type RawInfo,
  type RawVersion
} from '../../src/main/docker/system'

/**
 * Fixture-based mapping tests (§11).
 *
 * These pin the raw Engine API shape → view model contract, so a field rename upstream
 * fails here rather than silently rendering "unknown" in the UI.
 */

const infoFixture: RawInfo = {
  ID: 'ZQ7X:4KLM:AAAA:BBBB',
  Name: 'workstation',
  ServerVersion: '29.6.1',
  OperatingSystem: 'CachyOS',
  OSType: 'linux',
  Architecture: 'x86_64',
  KernelVersion: '7.1.3-2-cachyos',
  NCPU: 16,
  MemTotal: 67_108_864_000,
  Containers: 8,
  ContainersRunning: 3,
  ContainersPaused: 1,
  ContainersStopped: 4,
  Images: 8,
  Driver: 'overlay2',
  CgroupVersion: '2',
  DockerRootDir: '/var/lib/docker',
  Warnings: ['WARNING: No swap limit support'],
  SecurityOptions: ['name=seccomp,profile=builtin', 'name=cgroupns']
}

describe('mapInfo', () => {
  it('maps a full engine info payload', () => {
    const info = mapInfo(infoFixture)

    expect(info.serverVersion).toBe('29.6.1')
    expect(info.cpus).toBe(16)
    expect(info.containers).toEqual({ total: 8, running: 3, paused: 1, stopped: 4 })
    expect(info.warnings).toEqual(['WARNING: No swap limit support'])
  })

  it('detects rootless mode from the security options', () => {
    expect(mapInfo(infoFixture).rootless).toBe(false)
    expect(
      mapInfo({ ...infoFixture, SecurityOptions: ['name=seccomp', 'name=rootless'] }).rootless
    ).toBe(true)
  })

  it('degrades to safe defaults when the engine omits fields', () => {
    const info = mapInfo({})

    expect(info.serverVersion).toBe('unknown')
    expect(info.cpus).toBe(0)
    expect(info.containers).toEqual({ total: 0, running: 0, paused: 0, stopped: 0 })
    expect(info.warnings).toEqual([])
    expect(info.rootless).toBe(false)
  })

  it('treats a null warnings array as empty', () => {
    expect(mapInfo({ ...infoFixture, Warnings: null }).warnings).toEqual([])
  })
})

describe('mapVersion', () => {
  it('maps a version payload', () => {
    const raw: RawVersion = {
      Version: '29.6.1',
      ApiVersion: '1.52',
      MinAPIVersion: '1.24',
      GitCommit: 'abcdef1234567890',
      GoVersion: 'go1.24.1',
      Os: 'linux',
      Arch: 'amd64',
      KernelVersion: '7.1.3-2-cachyos',
      BuildTime: '2026-06-02T00:00:00.000000000+00:00'
    }

    expect(mapVersion(raw)).toEqual({
      version: '29.6.1',
      apiVersion: '1.52',
      minApiVersion: '1.24',
      gitCommit: 'abcdef1234567890',
      goVersion: 'go1.24.1',
      os: 'linux',
      arch: 'amd64',
      kernelVersion: '7.1.3-2-cachyos',
      buildTime: '2026-06-02T00:00:00.000000000+00:00'
    })
  })

  it('falls back to unknown for an empty payload', () => {
    expect(mapVersion({}).apiVersion).toBe('unknown')
  })
})

describe('mapDiskUsage', () => {
  const raw: RawDf = {
    LayersSize: 5_000_000_000,
    Images: [
      { Size: 900_000_000, SharedSize: 100_000_000, Containers: 2 },
      { Size: 400_000_000, SharedSize: 100_000_000, Containers: 0 },
      { Size: 200_000_000, SharedSize: 0, Containers: 0 }
    ],
    Containers: [
      { SizeRw: 10_000_000, State: 'running' },
      { SizeRw: 25_000_000, State: 'exited' }
    ],
    Volumes: [
      { UsageData: { Size: 300_000_000, RefCount: 1 } },
      { UsageData: { Size: 700_000_000, RefCount: 0 } }
    ],
    BuildCache: [
      { Size: 50_000_000, InUse: true },
      { Size: 150_000_000, InUse: false }
    ]
  }

  it('reports totals from the engine payload', () => {
    const df = mapDiskUsage(raw)

    expect(df.layersSizeBytes).toBe(5_000_000_000)
    expect(df.images.count).toBe(3)
    expect(df.containers.sizeBytes).toBe(35_000_000)
    expect(df.volumes.sizeBytes).toBe(1_000_000_000)
    expect(df.buildCache.sizeBytes).toBe(200_000_000)
  })

  it('counts only unreferenced resources as reclaimable', () => {
    const df = mapDiskUsage(raw)

    // Only the two images with no containers, minus their shared layers.
    expect(df.images.reclaimableBytes).toBe(500_000_000)
    // The running container's writable layer is not reclaimable.
    expect(df.containers.reclaimableBytes).toBe(25_000_000)
    expect(df.volumes.reclaimableBytes).toBe(700_000_000)
    expect(df.buildCache.reclaimableBytes).toBe(150_000_000)
  })

  it('never reports negative reclaimable space', () => {
    const df = mapDiskUsage({
      Images: [{ Size: 100, SharedSize: 500, Containers: 0 }]
    })

    expect(df.images.reclaimableBytes).toBe(0)
  })

  it('handles an engine with nothing on disk', () => {
    const df = mapDiskUsage({})

    expect(df.layersSizeBytes).toBe(0)
    expect(df.images).toEqual({ count: 0, sizeBytes: 0, reclaimableBytes: 0 })
    expect(df.volumes).toEqual({ count: 0, sizeBytes: 0, reclaimableBytes: 0 })
  })

  it('tolerates volumes reported without usage data', () => {
    const df = mapDiskUsage({ Volumes: [{ UsageData: null }, {}] })

    expect(df.volumes.count).toBe(2)
    expect(df.volumes.sizeBytes).toBe(0)
  })
})
