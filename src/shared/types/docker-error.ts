/**
 * Typed engine errors (§6).
 *
 * `category` is the distinction the UI actually reacts to: a connection error means the
 * whole app degrades to "not connected", while an operation error is local to one action
 * and leaves the rest of the UI usable.
 */
export type DockerErrorCategory = 'connection' | 'operation'

export type DockerErrorKind =
  // connection
  | 'socket-unreachable'
  | 'permission-denied'
  | 'tls-required'
  | 'api-version-unsupported'
  | 'timeout'
  // operation
  | 'not-found'
  | 'conflict'
  | 'invalid-request'
  | 'engine-error'
  | 'unknown'

export interface DockerError {
  readonly category: DockerErrorCategory
  readonly kind: DockerErrorKind
  /**
   * i18n key the renderer resolves for display (§10 — no hardcoded user-facing strings).
   */
  readonly messageKey: string
  /**
   * Developer-facing detail for logs. Never contains env values or credentials (§8).
   */
  readonly detail?: string
  readonly statusCode?: number
}

const CONNECTION_KINDS: ReadonlySet<DockerErrorKind> = new Set<DockerErrorKind>([
  'socket-unreachable',
  'permission-denied',
  'tls-required',
  'api-version-unsupported',
  'timeout'
])

export function isConnectionError(error: DockerError): boolean {
  return CONNECTION_KINDS.has(error.kind)
}
