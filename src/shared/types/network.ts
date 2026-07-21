/**
 * Network view models (§6 — map, don't leak).
 */

export interface NetworkSubnet {
  readonly subnet: string
  readonly gateway: string | undefined
}

export interface NetworkSummary {
  readonly id: string
  readonly shortId: string
  readonly name: string
  readonly driver: string
  readonly scope: string
  /** No outbound route: containers on it reach each other and nothing else. */
  readonly internal: boolean
  readonly ipv6: boolean
  readonly createdAtMs: number
  readonly subnets: readonly NetworkSubnet[]
  /** Names of the containers attached, so removal can say what it would disconnect. */
  readonly attached: readonly string[]
  readonly inUse: boolean
  /**
   * `bridge`, `host` and `none` are built into the engine. They cannot be removed, and
   * offering to is a dead end rather than a feature.
   */
  readonly predefined: boolean
  readonly compose?: string
}
