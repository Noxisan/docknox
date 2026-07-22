import type { DangerPlan, DangerTarget } from '@shared/types/danger'
import type { DockerError } from '@shared/types/docker-error'
import { err, ok, type Result } from '@shared/types/result'
import type { VolumeCreateRequest, VolumePruneScope, VolumeSummary } from '@shared/types/volume'
import type { EngineHandle } from './connection'
import type { RawContainer } from './containers'
import { toDockerError } from './errors'
import type { DangerGuard } from './guard/danger-guard'

/**
 * Volume domain service (§6, §7).
 *
 * This is the sharpest edge in the app. Removing a container is inconvenient; removing a
 * volume destroys the only copy of whatever was in it, and no pull brings it back. So
 * every target here is marked as destroying data, without exception, and the confirmation
 * names the containers that would lose their storage.
 */

/* ------------------------------------------------------------------ raw shapes */

export interface RawVolume {
  Name?: string
  Driver?: string
  Mountpoint?: string
  /** RFC3339, unlike the epoch seconds most other endpoints use. */
  CreatedAt?: string
  Labels?: Record<string, string> | null
  Scope?: string
  UsageData?: { Size?: number; RefCount?: number } | null
}

export interface RawVolumeList {
  Volumes?: RawVolume[] | null
  Warnings?: string[] | null
}

/* ---------------------------------------------------------------------- mappers */

/** The engine names generated volumes with a 64-character hex id and nothing else. */
const ANONYMOUS_NAME = /^[0-9a-f]{64}$/

export function isAnonymous(name: string): boolean {
  return ANONYMOUS_NAME.test(name)
}

/** Maps container mounts to the volumes they use, so usage is the engine's own truth. */
export function countVolumeUsage(containers: readonly RawContainer[]): Map<string, string[]> {
  const usage = new Map<string, string[]>()

  for (const container of containers) {
    const name = (container.Names?.[0] ?? container.Id ?? '').replace(/^\//, '')

    for (const mount of container.Mounts ?? []) {
      if (mount.Type !== 'volume' || mount.Name === undefined) continue
      const users = usage.get(mount.Name) ?? []
      // A container mounting the same volume twice is still one container at risk.
      if (!users.includes(name)) users.push(name)
      usage.set(mount.Name, users)
    }
  }

  return usage
}

function parseCreated(value: string | undefined): number {
  if (value === undefined || value.length === 0) return 0
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? 0 : parsed
}

export function mapVolume(
  raw: RawVolume,
  usage: ReadonlyMap<string, string[]> = new Map(),
  sizes: ReadonlyMap<string, number> = new Map()
): VolumeSummary {
  const name = raw.Name ?? ''
  const usedBy = usage.get(name) ?? []
  const project = raw.Labels?.['com.docker.compose.project']
  const composeVolume = raw.Labels?.['com.docker.compose.volume']
  const size = sizes.get(name) ?? raw.UsageData?.Size

  return {
    name,
    driver: raw.Driver ?? 'local',
    mountpoint: raw.Mountpoint ?? '',
    createdAtMs: parseCreated(raw.CreatedAt),
    // The engine reports -1 for "not computed"; that is unknown, not empty.
    sizeBytes: typeof size === 'number' && size >= 0 ? size : undefined,
    usedBy,
    inUse: usedBy.length > 0,
    anonymous: isAnonymous(name),
    ...(project !== undefined ? { compose: { project, volume: composeVolume ?? name } } : {})
  }
}

/* --------------------------------------------------------------------- service */

export interface VolumeRemoveRequest {
  readonly names: readonly string[]
}

function describeTarget(volume: VolumeSummary): DangerTarget {
  return {
    id: volume.name,
    label: volume.name,
    // Says what is at stake rather than repeating the name: which containers lose storage.
    detail: volume.usedBy.length > 0 ? volume.usedBy.join(', ') : volume.mountpoint,
    // Always. There is no such thing as a recoverable volume removal.
    destroysData: true
  }
}

export function createVolumeService(guard: DangerGuard) {
  /**
   * Creates a named volume and returns it mapped like any other. A fresh volume has no
   * containers and no computed size, so it maps with empty usage. Non-destructive — it
   * adds storage rather than removing it — so it is not routed through the guard (§7).
   */
  async function create(
    handle: EngineHandle,
    request: VolumeCreateRequest
  ): Promise<Result<VolumeSummary, DockerError>> {
    try {
      const raw = (await handle.client.createVolume({ Name: request.name })) as RawVolume
      return ok(mapVolume(raw))
    } catch (cause) {
      return err(toDockerError(cause))
    }
  }

  /**
   * Lists volumes with usage from the container list and sizes from disk usage.
   *
   * Disk usage is a separate, slower call and is allowed to fail on its own: knowing which
   * volumes exist and who uses them matters more than knowing how large they are, and a
   * slow `df` must not make the page unusable.
   */
  async function list(handle: EngineHandle): Promise<Result<VolumeSummary[], DockerError>> {
    try {
      const [listed, containers] = await Promise.all([
        handle.client.listVolumes() as Promise<RawVolumeList>,
        handle.client.listContainers({ all: true }) as Promise<RawContainer[]>
      ])

      const sizes = new Map<string, number>()
      try {
        const df = (await handle.client.df()) as { Volumes?: RawVolume[] | null }
        for (const volume of df.Volumes ?? []) {
          const size = volume.UsageData?.Size
          if (volume.Name !== undefined && typeof size === 'number' && size >= 0) {
            sizes.set(volume.Name, size)
          }
        }
      } catch {
        // Sizes stay unknown, and the UI says so rather than showing a confident zero.
      }

      const usage = countVolumeUsage(containers)
      return ok((listed.Volumes ?? []).map((raw) => mapVolume(raw, usage, sizes)))
    } catch (cause) {
      return err(toDockerError(cause))
    }
  }

  async function removeEach(
    handle: EngineHandle,
    volumes: readonly VolumeSummary[],
    kind: 'volume.remove' | 'system.prune'
  ): Promise<
    Result<
      { kind: typeof kind; succeeded: string[]; failed: { id: string; messageKey: string }[] },
      DockerError
    >
  > {
    const succeeded: string[] = []
    const failed: { id: string; messageKey: string }[] = []

    for (const volume of volumes) {
      try {
        // Never forced. A volume that gained a container between the plan and the
        // confirmation must fail loudly rather than be torn out from under it (§7).
        await handle.client.getVolume(volume.name).remove({})
        succeeded.push(volume.name)
      } catch (cause) {
        failed.push({ id: volume.name, messageKey: toDockerError(cause).messageKey })
      }
    }

    return ok({ kind, succeeded, failed })
  }

  function proposeRemove(
    handle: EngineHandle,
    request: VolumeRemoveRequest,
    known: readonly VolumeSummary[]
  ): DangerPlan {
    const selected = known.filter((volume) => request.names.includes(volume.name))
    const inUse = selected.filter((volume) => volume.inUse)

    return guard.propose(
      {
        kind: 'volume.remove',
        targets: selected.map(describeTarget),
        summaryKey: inUse.length > 0 ? 'danger.volume.removeInUse' : 'danger.volume.remove',
        summaryParams: {
          count: selected.length,
          inUse: inUse.length,
          containers: inUse.flatMap((volume) => volume.usedBy).join(', ')
        }
      },
      () => removeEach(handle, selected, 'volume.remove')
    )
  }

  /**
   * Enumerates what a prune would take before it takes it.
   *
   * `anonymous` is the safe sweep — engine-generated volumes nobody named. `unused` also
   * takes named volumes, which is where someone's database ends up if they are not paying
   * attention, so the two are separate choices rather than one button.
   */
  function proposePrune(
    handle: EngineHandle,
    scope: VolumePruneScope,
    known: readonly VolumeSummary[]
  ): DangerPlan {
    const eligible = known.filter((volume) =>
      scope === 'anonymous' ? volume.anonymous && !volume.inUse : !volume.inUse
    )

    const named = eligible.filter((volume) => !volume.anonymous)
    const bytes = eligible.reduce((total, volume) => total + (volume.sizeBytes ?? 0), 0)
    const sizesKnown = eligible.every((volume) => volume.sizeBytes !== undefined)

    return guard.propose(
      {
        kind: 'volume.remove',
        targets: eligible.map(describeTarget),
        summaryKey:
          scope === 'anonymous' ? 'danger.volume.pruneAnonymous' : 'danger.volume.pruneUnused',
        summaryParams: {
          count: eligible.length,
          named: named.length,
          // Reported as 0 when unknown, and the copy says "at least", so the number never
          // overstates what is known.
          bytes: sizesKnown ? bytes : 0
        }
      },
      () => removeEach(handle, eligible, 'volume.remove')
    )
  }

  return { list, create, proposeRemove, proposePrune }
}

export type VolumeService = ReturnType<typeof createVolumeService>
