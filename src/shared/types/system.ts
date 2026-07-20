/**
 * System view models (§6 — map, don't leak).
 *
 * These are docknox's own shapes. The renderer never sees raw Engine API JSON, so the
 * services can absorb field renames and API-version differences in one place.
 */

export interface EngineVersion {
  readonly version: string
  readonly apiVersion: string
  readonly minApiVersion: string
  readonly gitCommit: string
  readonly goVersion: string
  readonly os: string
  readonly arch: string
  readonly kernelVersion: string
  readonly buildTime: string
}

export interface ContainerCounts {
  readonly total: number
  readonly running: number
  readonly paused: number
  readonly stopped: number
}

export interface SystemInfo {
  readonly id: string
  readonly name: string
  readonly serverVersion: string
  readonly operatingSystem: string
  readonly osType: string
  readonly architecture: string
  readonly kernelVersion: string
  readonly cpus: number
  readonly memoryBytes: number
  readonly containers: ContainerCounts
  readonly images: number
  readonly storageDriver: string
  readonly cgroupVersion: string
  /** Surfaced prominently — a rootless engine is the least-privilege setup docknox prefers (§7). */
  readonly rootless: boolean
  readonly dockerRootDir: string
  readonly warnings: readonly string[]
}

export interface DiskUsageEntry {
  readonly count: number
  readonly sizeBytes: number
  readonly reclaimableBytes: number
}

export interface DiskUsage {
  readonly layersSizeBytes: number
  readonly images: DiskUsageEntry
  readonly containers: DiskUsageEntry
  readonly volumes: DiskUsageEntry
  readonly buildCache: DiskUsageEntry
}
