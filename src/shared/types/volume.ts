/**
 * Volume view models (§6 — map, don't leak).
 */

/** Compose labels a volume carries when it belongs to a project. */
export interface VolumeComposeRef {
  readonly project: string
  readonly volume: string
}

export interface VolumeSummary {
  readonly name: string
  readonly driver: string
  /** Where the engine keeps the data on the host. */
  readonly mountpoint: string
  readonly createdAtMs: number
  /**
   * Undefined when the engine has not computed disk usage. That is a different statement
   * from zero, and a prune warning must not claim "frees 0 B" when it simply does not know.
   */
  readonly sizeBytes: number | undefined
  /** Names of the containers mounting it, so the UI can say what would break (§1). */
  readonly usedBy: readonly string[]
  readonly inUse: boolean
  /**
   * An unnamed volume the engine generated for a container's VOLUME instruction. These are
   * what accumulate invisibly, and the only ones nobody chose a name for.
   */
  readonly anonymous: boolean
  readonly compose?: VolumeComposeRef
}

/** What a volume prune should sweep. Both enumerate their targets first (§7). */
export type VolumePruneScope = 'anonymous' | 'unused'
