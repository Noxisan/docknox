import type { DockerError } from '@shared/types/docker-error'
import { err, ok, type Result } from '@shared/types/result'
import type {
  ContainerCounts,
  DiskUsage,
  DiskUsageEntry,
  EngineVersion,
  SystemInfo
} from '@shared/types/system'
import type { EngineHandle } from './connection'
import { toDockerError } from './errors'

/**
 * System domain service: info / version / disk usage (§6).
 *
 * The mappers below are pure and exported so they can be tested against recorded Engine
 * API payloads without a live daemon.
 */

/* ------------------------------------------------------------------ raw shapes */

export interface RawInfo {
  ID?: string
  Name?: string
  ServerVersion?: string
  OperatingSystem?: string
  OSType?: string
  Architecture?: string
  KernelVersion?: string
  NCPU?: number
  MemTotal?: number
  Containers?: number
  ContainersRunning?: number
  ContainersPaused?: number
  ContainersStopped?: number
  Images?: number
  Driver?: string
  CgroupVersion?: string
  DockerRootDir?: string
  Warnings?: string[] | null
  SecurityOptions?: string[] | null
}

export interface RawVersion {
  Version?: string
  ApiVersion?: string
  MinAPIVersion?: string
  GitCommit?: string
  GoVersion?: string
  Os?: string
  Arch?: string
  KernelVersion?: string
  BuildTime?: string
}

export interface RawDfImage {
  Size?: number
  SharedSize?: number
  Containers?: number
}

export interface RawDfContainer {
  SizeRw?: number
  State?: string
}

export interface RawDfVolume {
  UsageData?: { Size?: number; RefCount?: number } | null
}

export interface RawDfBuildCache {
  Size?: number
  InUse?: boolean
}

export interface RawDf {
  LayersSize?: number
  Images?: RawDfImage[] | null
  Containers?: RawDfContainer[] | null
  Volumes?: RawDfVolume[] | null
  BuildCache?: RawDfBuildCache[] | null
}

/* ---------------------------------------------------------------------- mappers */

const UNKNOWN = 'unknown'

function num(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function containerCounts(raw: RawInfo): ContainerCounts {
  return {
    total: num(raw.Containers),
    running: num(raw.ContainersRunning),
    paused: num(raw.ContainersPaused),
    stopped: num(raw.ContainersStopped)
  }
}

/** The engine advertises rootless mode as a security option rather than a boolean. */
function isRootless(securityOptions: string[] | null | undefined): boolean {
  return (securityOptions ?? []).some((option) => option.includes('name=rootless'))
}

export function mapInfo(raw: RawInfo): SystemInfo {
  return {
    id: raw.ID ?? UNKNOWN,
    name: raw.Name ?? UNKNOWN,
    serverVersion: raw.ServerVersion ?? UNKNOWN,
    operatingSystem: raw.OperatingSystem ?? UNKNOWN,
    osType: raw.OSType ?? UNKNOWN,
    architecture: raw.Architecture ?? UNKNOWN,
    kernelVersion: raw.KernelVersion ?? UNKNOWN,
    cpus: num(raw.NCPU),
    memoryBytes: num(raw.MemTotal),
    containers: containerCounts(raw),
    images: num(raw.Images),
    storageDriver: raw.Driver ?? UNKNOWN,
    cgroupVersion: raw.CgroupVersion ?? UNKNOWN,
    rootless: isRootless(raw.SecurityOptions),
    dockerRootDir: raw.DockerRootDir ?? UNKNOWN,
    warnings: raw.Warnings ?? []
  }
}

export function mapVersion(raw: RawVersion): EngineVersion {
  return {
    version: raw.Version ?? UNKNOWN,
    apiVersion: raw.ApiVersion ?? UNKNOWN,
    minApiVersion: raw.MinAPIVersion ?? UNKNOWN,
    gitCommit: raw.GitCommit ?? UNKNOWN,
    goVersion: raw.GoVersion ?? UNKNOWN,
    os: raw.Os ?? UNKNOWN,
    arch: raw.Arch ?? UNKNOWN,
    kernelVersion: raw.KernelVersion ?? UNKNOWN,
    buildTime: raw.BuildTime ?? UNKNOWN
  }
}

function entry(count: number, sizeBytes: number, reclaimableBytes: number): DiskUsageEntry {
  return { count, sizeBytes, reclaimableBytes: Math.max(0, reclaimableBytes) }
}

/**
 * Mirrors `docker system df` accounting: something is reclaimable when nothing references
 * it. These are the numbers a prune would act on, so they must never be optimistic — an
 * over-stated "reclaimable" would understate what a prune actually destroys (§7).
 */
export function mapDiskUsage(raw: RawDf): DiskUsage {
  const images = raw.Images ?? []
  const containers = raw.Containers ?? []
  const volumes = raw.Volumes ?? []
  const buildCache = raw.BuildCache ?? []

  const layersSizeBytes = num(raw.LayersSize)

  const imagesReclaimable = images
    .filter((image) => num(image.Containers) === 0)
    .reduce((total, image) => total + Math.max(0, num(image.Size) - num(image.SharedSize)), 0)

  const containersSize = containers.reduce((total, c) => total + num(c.SizeRw), 0)
  const containersReclaimable = containers
    .filter((c) => c.State !== 'running')
    .reduce((total, c) => total + num(c.SizeRw), 0)

  const volumesSize = volumes.reduce((total, v) => total + num(v.UsageData?.Size), 0)
  const volumesReclaimable = volumes
    .filter((v) => num(v.UsageData?.RefCount) === 0)
    .reduce((total, v) => total + num(v.UsageData?.Size), 0)

  const cacheSize = buildCache.reduce((total, c) => total + num(c.Size), 0)
  const cacheReclaimable = buildCache
    .filter((c) => c.InUse !== true)
    .reduce((total, c) => total + num(c.Size), 0)

  return {
    layersSizeBytes,
    images: entry(images.length, layersSizeBytes, imagesReclaimable),
    containers: entry(containers.length, containersSize, containersReclaimable),
    volumes: entry(volumes.length, volumesSize, volumesReclaimable),
    buildCache: entry(buildCache.length, cacheSize, cacheReclaimable)
  }
}

/* --------------------------------------------------------------------- service */

async function call<T>(
  fn: () => Promise<unknown>,
  map: (raw: never) => T
): Promise<Result<T, DockerError>> {
  try {
    const raw = await fn()
    return ok(map(raw as never))
  } catch (cause) {
    return err(toDockerError(cause))
  }
}

export const systemService = {
  info(handle: EngineHandle): Promise<Result<SystemInfo, DockerError>> {
    return call(() => handle.client.info(), mapInfo)
  },
  version(handle: EngineHandle): Promise<Result<EngineVersion, DockerError>> {
    return call(() => handle.client.version(), mapVersion)
  },
  diskUsage(handle: EngineHandle): Promise<Result<DiskUsage, DockerError>> {
    return call(() => handle.client.df(), mapDiskUsage)
  }
}
