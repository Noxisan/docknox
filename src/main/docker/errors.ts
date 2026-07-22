import type { DockerError, DockerErrorKind } from '@shared/types/docker-error'

/**
 * Translates whatever dockerode/node throws into docknox's typed error shape (§6).
 *
 * The point of the split is that the UI treats a dead socket (whole app degrades) very
 * differently from "no such container" (one action failed), so the kind is decided here
 * once rather than being re-sniffed from error strings all over the app.
 */

interface ErrnoLike {
  readonly code?: string
  readonly errno?: number
  readonly statusCode?: number
  readonly message?: string
  readonly reason?: string
  readonly json?: { readonly message?: string }
}

function asErrnoLike(cause: unknown): ErrnoLike {
  return typeof cause === 'object' && cause !== null ? (cause as ErrnoLike) : {}
}

/** Node/libuv socket failures — these are always connection-level. */
function kindFromErrno(code: string | undefined): DockerErrorKind | undefined {
  switch (code) {
    case 'ENOENT':
    case 'ECONNREFUSED':
    case 'ECONNRESET':
    case 'EPIPE':
    case 'ENOTFOUND':
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
      return 'socket-unreachable'
    case 'EACCES':
    case 'EPERM':
      return 'permission-denied'
    case 'ETIMEDOUT':
    case 'ESOCKETTIMEDOUT':
      return 'timeout'
    case 'EPROTO':
      return 'tls-required'
    default:
      return undefined
  }
}

/** Engine HTTP responses — these are operation-level unless the engine refused us outright. */
function kindFromStatus(status: number | undefined): DockerErrorKind | undefined {
  if (status === undefined) return undefined
  if (status === 404) return 'not-found'
  if (status === 409) return 'conflict'
  if (status === 400 || status === 422) return 'invalid-request'
  if (status === 401 || status === 403) return 'permission-denied'
  if (status >= 500) return 'engine-error'
  return undefined
}

const MESSAGE_KEYS: Record<DockerErrorKind, string> = {
  'socket-unreachable': 'errors.docker.socketUnreachable',
  'permission-denied': 'errors.docker.permissionDenied',
  'tls-required': 'errors.docker.tlsRequired',
  'api-version-unsupported': 'errors.docker.apiVersionUnsupported',
  timeout: 'errors.docker.timeout',
  'not-found': 'errors.docker.notFound',
  conflict: 'errors.docker.conflict',
  'invalid-request': 'errors.docker.invalidRequest',
  'engine-error': 'errors.docker.engineError',
  unknown: 'errors.docker.unknown'
}

const CONNECTION_KINDS: ReadonlySet<DockerErrorKind> = new Set<DockerErrorKind>([
  'socket-unreachable',
  'permission-denied',
  'tls-required',
  'api-version-unsupported',
  'timeout'
])

/**
 * Extracts a short developer-facing detail. Engine error bodies are safe to keep, but we
 * cap the length so an unexpectedly large payload can never flood the logs (§8).
 */
function detailFrom(e: ErrnoLike): string | undefined {
  const raw = e.json?.message ?? e.reason ?? e.message
  if (typeof raw !== 'string' || raw.length === 0) return undefined
  return raw.length > 300 ? `${raw.slice(0, 300)}…` : raw
}

export function toDockerError(cause: unknown): DockerError {
  const e = asErrnoLike(cause)
  const kind = kindFromErrno(e.code) ?? kindFromStatus(e.statusCode) ?? 'unknown'
  const detail = detailFrom(e)

  return {
    category: CONNECTION_KINDS.has(kind) ? 'connection' : 'operation',
    kind,
    messageKey: MESSAGE_KEYS[kind],
    ...(detail !== undefined ? { detail } : {}),
    ...(e.statusCode !== undefined ? { statusCode: e.statusCode } : {})
  }
}

export function connectionError(kind: DockerErrorKind, detail?: string): DockerError {
  return {
    category: 'connection',
    kind,
    messageKey: MESSAGE_KEYS[kind],
    ...(detail !== undefined ? { detail } : {})
  }
}

/** An operation-level error the service raises itself, without a round trip to the engine. */
export function operationError(kind: DockerErrorKind, detail?: string): DockerError {
  return {
    category: 'operation',
    kind,
    messageKey: MESSAGE_KEYS[kind],
    ...(detail !== undefined ? { detail } : {})
  }
}
