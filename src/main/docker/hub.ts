import type { DockerError } from '@shared/types/docker-error'
import { err, ok, type Result } from '@shared/types/result'
import type { HubImage } from '@shared/types/hub'

/**
 * Docker Hub search (§8).
 *
 * This is the one place docknox talks to anything other than the Docker engine, so it is
 * deliberately narrow:
 *
 *  - It runs only when the user types a query and asks for results. Nothing is fetched on
 *    open, nothing is prefetched, and no telemetry rides along.
 *  - It is a read of a public catalogue. No credentials are sent, and none are accepted.
 *  - It lives in the main process. The renderer has no network access under the CSP and
 *    never learns the endpoint (§3).
 *
 * The user should know their search terms leave the machine; the UI says so.
 */

const ENDPOINT = 'https://hub.docker.com/v2/search/repositories'
const TIMEOUT_MS = 8_000
const PAGE_SIZE = 25

interface RawHubResult {
  repo_name?: string
  short_description?: string
  star_count?: number
  pull_count?: number
  is_official?: boolean
  is_automated?: boolean
}

export function mapHubResult(raw: RawHubResult): HubImage | undefined {
  const name = raw.repo_name
  if (name === undefined || name.length === 0) return undefined

  return {
    name,
    // Official images are addressed without their `library/` prefix when pulled.
    reference: name.startsWith('library/') ? name.slice('library/'.length) : name,
    description: raw.short_description ?? '',
    stars: typeof raw.star_count === 'number' ? raw.star_count : 0,
    pulls: typeof raw.pull_count === 'number' ? raw.pull_count : 0,
    official: raw.is_official === true
  }
}

function networkError(kind: DockerError['kind'], detail: string): DockerError {
  return { category: 'operation', kind, messageKey: 'errors.hub.unreachable', detail }
}

export async function searchHub(query: string): Promise<Result<HubImage[], DockerError>> {
  const term = query.trim()
  if (term.length === 0) return ok([])

  const url = `${ENDPOINT}?query=${encodeURIComponent(term)}&page_size=${PAGE_SIZE}`

  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'application/json' }
    })

    if (!response.ok) {
      return err(
        networkError(
          response.status === 429 ? 'conflict' : 'engine-error',
          `Docker Hub responded ${response.status}`
        )
      )
    }

    const payload = (await response.json()) as { results?: RawHubResult[] }
    const results = (payload.results ?? [])
      .map(mapHubResult)
      .filter((image): image is HubImage => image !== undefined)

    return ok(results)
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause)
    return err(networkError(detail.includes('timed out') ? 'timeout' : 'unknown', detail))
  }
}
