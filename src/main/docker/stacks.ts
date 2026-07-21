import type { DockerError } from '@shared/types/docker-error'
import { err, ok, type Result } from '@shared/types/result'
import type { StackBlueprint, StackProgress, StackResult, StackService } from '@shared/types/stack'
import { containerName, networkName, volumeName } from '@shared/stack-naming'
import type { EngineHandle } from './connection'
import { toDockerError } from './errors'

/**
 * Stack builder (§6).
 *
 * Turns a reviewed blueprint into running containers: one network, one container per
 * service, created in dependency order and labelled as a Compose project so the stack
 * groups in the container list exactly like a `docker compose up` would.
 *
 * Two deliberate restraints:
 *
 *  - It creates only what the blueprint names. There is no implicit pull of anything else,
 *    no auto-prune, no reuse of an existing container that happens to share a name (§7).
 *  - A failure part-way through does not roll back. Containers already created belong to
 *    the user now, and removing them would be a destructive engine call outside the
 *    DangerGuard (§7). The outcome reports exactly what exists so they can decide.
 */

/* ------------------------------------------------------------------- ordering */

/**
 * Orders services so every dependency is created before the service that needs it.
 *
 * A cycle is refused rather than broken arbitrarily: two services that each declare they
 * need the other is a blueprint bug, and silently picking a start order would produce a
 * stack that works by luck.
 */
export function orderServices(
  services: readonly StackService[]
): Result<StackService[], DockerError> {
  const byId = new Map(services.map((service) => [service.id, service]))
  const ordered: StackService[] = []
  const state = new Map<string, 'visiting' | 'done'>()

  const visit = (service: StackService): boolean => {
    const mark = state.get(service.id)
    if (mark === 'done') return true
    if (mark === 'visiting') return false

    state.set(service.id, 'visiting')
    for (const dependency of service.dependsOn) {
      const next = byId.get(dependency)
      // A dependency outside the stack is not an error: the user may point a service at
      // something they run elsewhere. Only ordering within this stack is our business.
      if (next !== undefined && !visit(next)) return false
    }
    state.set(service.id, 'done')
    ordered.push(service)
    return true
  }

  for (const service of services) {
    if (!visit(service)) {
      return err({
        category: 'operation',
        kind: 'invalid-request',
        messageKey: 'errors.stack.dependencyCycle',
        detail: `Cyclic dependency around "${service.id}"`
      })
    }
  }

  return ok(ordered)
}

/* ------------------------------------------------------------- create options */

function portKey(port: { containerPort: number; protocol: string }): string {
  return `${port.containerPort}/${port.protocol}`
}

/**
 * Builds the Engine create payload for one service. Pure, so what the wizard promises can
 * be asserted in tests without a daemon.
 */
export function toCreateOptions(
  project: string,
  service: StackService,
  network: string
): Record<string, unknown> {
  const exposed: Record<string, Record<string, never>> = {}
  const bindings: Record<string, { HostPort: string }[]> = {}

  for (const port of service.ports) {
    const key = portKey(port)
    exposed[key] = {}
    if (port.hostPort !== undefined) {
      bindings[key] = [{ HostPort: String(port.hostPort) }]
    }
  }

  return {
    name: containerName(project, service.id),
    Image: `${service.image}:${service.tag}`,
    Labels: {
      // The same labels Compose writes, which is what makes the stack group in the UI.
      'com.docker.compose.project': project,
      'com.docker.compose.service': service.id,
      'dev.docknox.created-by': 'wizard'
    },
    Env: service.env.map((entry) => `${entry.key}=${entry.value}`),
    ExposedPorts: exposed,
    HostConfig: {
      PortBindings: bindings,
      Binds: service.volumes.map(
        (volume) => `${volumeName(project, service.id, volume.name)}:${volume.containerPath}`
      ),
      RestartPolicy:
        service.restart === 'on-failure'
          ? { Name: 'on-failure', MaximumRetryCount: 3 }
          : { Name: service.restart },
      NetworkMode: network
    },
    NetworkingConfig: {
      // Reachable by service id as well as container name, so an env var pointing at
      // either resolves inside the network.
      EndpointsConfig: { [network]: { Aliases: [service.id] } }
    }
  }
}

/* -------------------------------------------------------------- pull progress */

interface PullLayer {
  current: number
  total: number
}

/**
 * Aggregates the engine's per-layer pull output into one ratio.
 *
 * The engine reports each layer separately and repeats totals as they are revised, so
 * layers are tracked by id and summed rather than accumulated — otherwise a re-reported
 * layer would push progress past 100%.
 */
export function createPullTracker(): {
  push(frame: Record<string, unknown>): number | undefined
} {
  const layers = new Map<string, PullLayer>()

  return {
    push(frame) {
      const id = typeof frame['id'] === 'string' ? frame['id'] : undefined
      const detail = frame['progressDetail']
      if (id === undefined || typeof detail !== 'object' || detail === null) return undefined

      const { current, total } = detail as { current?: number; total?: number }
      if (typeof total !== 'number' || total <= 0) return undefined

      layers.set(id, { current: typeof current === 'number' ? current : 0, total })

      let done = 0
      let size = 0
      for (const layer of layers.values()) {
        done += layer.current
        size += layer.total
      }

      return size === 0 ? undefined : Math.min(1, done / size)
    }
  }
}

/* --------------------------------------------------------------------- service */

export type ProgressSink = (progress: StackProgress) => void

/** Progress is coalesced onto this interval; layer frames arrive far faster than any UI needs. */
const PROGRESS_INTERVAL_MS = 120

export function createStackService() {
  async function ensureNetwork(
    handle: EngineHandle,
    name: string
  ): Promise<Result<void, DockerError>> {
    try {
      const existing = (await handle.client.listNetworks({
        filters: JSON.stringify({ name: [name] })
      })) as { Name?: string }[]

      if (existing.some((network) => network.Name === name)) return ok(undefined)

      await handle.client.createNetwork({ Name: name, Driver: 'bridge', CheckDuplicate: true })
      return ok(undefined)
    } catch (cause) {
      return err(toDockerError(cause))
    }
  }

  async function hasImage(handle: EngineHandle, reference: string): Promise<boolean> {
    try {
      await handle.client.getImage(reference).inspect()
      return true
    } catch {
      // Any failure to inspect means "not usable locally"; the pull will surface the real
      // reason if there is one.
      return false
    }
  }

  /** Pulls an image, reporting an aggregate ratio while layers arrive. */
  async function pullImage(
    handle: EngineHandle,
    reference: string,
    serviceId: string,
    onProgress: ProgressSink
  ): Promise<Result<void, DockerError>> {
    try {
      const stream = (await handle.client.pull(reference)) as NodeJS.ReadableStream
      const tracker = createPullTracker()
      let lastSent = 0

      await new Promise<void>((resolve, reject) => {
        handle.client.modem.followProgress(
          stream,
          (error: Error | null) => {
            if (error === null) resolve()
            else reject(error)
          },
          (frame: Record<string, unknown>) => {
            const ratio = tracker.push(frame)
            const now = Date.now()
            if (ratio === undefined || now - lastSent < PROGRESS_INTERVAL_MS) return
            lastSent = now
            onProgress({ phase: 'pulling', serviceId, ratio })
          }
        )
      })

      return ok(undefined)
    } catch (cause) {
      return err(toDockerError(cause))
    }
  }

  /**
   * Creates and starts every service in the blueprint.
   *
   * Images already present are not re-pulled: the wizard should not reach the network for
   * something the engine already has, and a silent background pull is exactly the kind of
   * unasked-for work §7 rules out.
   */
  async function create(
    handle: EngineHandle,
    blueprint: StackBlueprint,
    onProgress: ProgressSink
  ): Promise<Result<StackResult, DockerError>> {
    const ordered = orderServices(blueprint.services)
    if (!ordered.ok) return err(ordered.error)

    const project = blueprint.name
    const network = networkName(project)
    const created: string[] = []
    const started: string[] = []

    for (const service of ordered.value) {
      const reference = `${service.image}:${service.tag}`
      if (await hasImage(handle, reference)) continue

      onProgress({ phase: 'pulling', serviceId: service.id, ratio: 0 })
      const pulled = await pullImage(handle, reference, service.id, onProgress)
      if (!pulled.ok) return err(pulled.error)
    }

    onProgress({ phase: 'network' })
    const networkReady = await ensureNetwork(handle, network)
    if (!networkReady.ok) return err(networkReady.error)

    for (const service of ordered.value) {
      onProgress({ phase: 'creating', serviceId: service.id })
      try {
        const container = await handle.client.createContainer(
          toCreateOptions(project, service, network) as never
        )
        created.push(containerName(project, service.id))

        onProgress({ phase: 'starting', serviceId: service.id })
        await container.start()
        started.push(containerName(project, service.id))
      } catch (cause) {
        const error = toDockerError(cause)
        // Everything created so far stays. Reporting it is more useful than a rollback the
        // user did not ask for and could not review (§7).
        onProgress({
          phase: 'failed',
          serviceId: service.id,
          messageKey: error.messageKey,
          ...(error.detail !== undefined ? { detail: error.detail } : {})
        })
        return err(error)
      }
    }

    onProgress({ phase: 'done' })
    return ok({ project, created, started })
  }

  return { create }
}

export type StackService_ = ReturnType<typeof createStackService>
