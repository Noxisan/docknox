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

/**
 * Docker's own network-name grammar: an alphanumeric start, then word-ish characters
 * (letters, digits, `_`, `.`, `-`). Shared so the create field and the IPC schema validate
 * against the rule the daemon enforces rather than surfacing a bad name as an engine error.
 */
export const NETWORK_NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_.-]+$/

/**
 * A request to create a network. Driver is left to the engine's default (`bridge`); an
 * internal network has no outbound route, so its containers reach each other and nothing else.
 */
export interface NetworkCreateRequest {
  readonly name: string
  readonly internal: boolean
}

/**
 * Attaching or detaching one container to/from one network. Reversible and loses no data, so
 * it is frictionless — unlike removing the network, which cuts every attachment at once (§7).
 */
export interface NetworkConnectionRequest {
  readonly networkId: string
  readonly containerId: string
}
