import { join } from 'node:path'
import { MessageChannelMain, utilityProcess, type UtilityProcess, type WebContents } from 'electron'
import type { EngineTransport } from '@shared/types/engine'
import type { StreamRequest, WorkerCommand, WorkerNotice } from '@shared/types/stream'
import type { DockerError } from '@shared/types/docker-error'
import { connectionError } from '../docker/errors'
import { err, ok, type Result } from '@shared/types/result'

/**
 * Owns the stream worker and routes one MessagePort per subscription (§3).
 *
 * Main deliberately stays out of the data path: it mints a channel, hands one end to the
 * worker and the other to the renderer, then steps aside. Frames never pass through here,
 * so a container logging at full tilt cannot stall the main thread.
 */

interface ActiveSubscription {
  readonly webContentsId: number
  readonly request: StreamRequest
}

export class StreamHub {
  #worker: UtilityProcess | undefined
  #subscriptions = new Map<string, ActiveSubscription>()

  /** Spawns the worker and points it at the engine. Safe to call repeatedly. */
  start(transport: EngineTransport): void {
    this.stop()

    const worker = utilityProcess.fork(join(__dirname, 'stream-worker.js'), [], {
      serviceName: 'docknox-streams',
      stdio: 'inherit'
    })

    worker.on('exit', () => {
      // Every subscription died with the process; drop them so nothing looks alive.
      this.#subscriptions.clear()
      if (this.#worker === worker) this.#worker = undefined
    })

    worker.on('message', (notice: WorkerNotice) => {
      if (notice.type === 'closed' || notice.type === 'failed') {
        this.#subscriptions.delete(notice.subscriptionId)
      }
    })

    this.#worker = worker
    this.#post({ type: 'connect', transport })
  }

  stop(): void {
    if (this.#worker === undefined) return
    this.#post({ type: 'shutdown' })
    this.#worker.kill()
    this.#worker = undefined
    this.#subscriptions.clear()
  }

  /**
   * Creates a subscription and hands the renderer its port.
   *
   * The renderer half is delivered as a transferred MessagePort rather than a channel
   * name, so a subscription cannot be spoofed or eavesdropped by guessing an id.
   */
  subscribe(
    webContents: WebContents,
    subscriptionId: string,
    request: StreamRequest
  ): Result<void, DockerError> {
    const worker = this.#worker
    if (worker === undefined) {
      return err(
        connectionError('socket-unreachable', 'No engine connected; stream worker is not running.')
      )
    }
    if (this.#subscriptions.has(subscriptionId)) {
      return err(
        connectionError('socket-unreachable', `Duplicate subscription id: ${subscriptionId}`)
      )
    }

    const { port1, port2 } = new MessageChannelMain()

    worker.postMessage({ type: 'subscribe', subscriptionId, request } satisfies WorkerCommand, [
      port1
    ])
    webContents.postMessage('streams:port', { subscriptionId }, [port2])

    this.#subscriptions.set(subscriptionId, { webContentsId: webContents.id, request })
    return ok(undefined)
  }

  unsubscribe(subscriptionId: string): void {
    if (!this.#subscriptions.has(subscriptionId)) return
    this.#subscriptions.delete(subscriptionId)
    this.#post({ type: 'unsubscribe', subscriptionId })
  }

  /**
   * Drops every subscription belonging to a window. Called when it closes or reloads, so
   * a navigated-away view can never leave a stream running (§6).
   */
  releaseFor(webContentsId: number): void {
    for (const [subscriptionId, subscription] of [...this.#subscriptions]) {
      if (subscription.webContentsId === webContentsId) {
        this.unsubscribe(subscriptionId)
      }
    }
  }

  /** Live subscription count — used by tests to prove teardown leaves nothing behind. */
  activeCount(): number {
    return this.#subscriptions.size
  }

  #post(command: WorkerCommand): void {
    this.#worker?.postMessage(command)
  }
}
