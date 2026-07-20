import Docker from 'dockerode'
import type { MessagePortMain } from 'electron'
import type { EngineTransport } from '@shared/types/engine'
import type {
  EngineEvent,
  StreamFrame,
  StreamRequest,
  WorkerCommand,
  WorkerNotice
} from '@shared/types/stream'
import { toDockerError } from '../docker/errors'

/**
 * Stream worker (§3).
 *
 * Runs in a utilityProcess so a chatty engine stream never competes with the UI or the
 * main thread, and a crash here cannot take the app down. Frames go directly to the
 * renderer over a transferred MessagePort — the main process is not in the data path.
 *
 * Engine streams are reference-counted: several subscribers watching the same thing share
 * one connection to the daemon, and the underlying stream is destroyed the moment the last
 * one goes away. No orphaned streams (§6).
 */

interface NodeStream {
  on(event: 'data', listener: (chunk: Buffer) => void): void
  on(event: 'error', listener: (error: Error) => void): void
  on(event: 'end', listener: () => void): void
  destroy(): void
}

interface SharedStream {
  readonly key: string
  stream: NodeStream | undefined
  readonly subscribers: Map<string, MessagePortMain>
  /** Buffers partial lines between chunks — JSON objects can straddle a chunk boundary. */
  buffer: string
  closed: boolean
}

const parentPort = process.parentPort

let client: Docker | undefined
const streams = new Map<string, SharedStream>()
/** subscriptionId → stream key, so unsubscribe can find its stream in one hop. */
const subscriptionIndex = new Map<string, string>()

function notify(notice: WorkerNotice): void {
  parentPort.postMessage(notice)
}

function streamKey(request: StreamRequest): string {
  return request.kind
}

function send(port: MessagePortMain, frame: StreamFrame): void {
  try {
    port.postMessage(frame)
  } catch {
    // The renderer went away mid-send; teardown is already in flight.
  }
}

function broadcast(shared: SharedStream, frame: StreamFrame): void {
  for (const port of shared.subscribers.values()) {
    send(port, frame)
  }
}

let eventSequence = 0

function toEngineEvent(raw: Record<string, unknown>): EngineEvent {
  const actor = (raw['Actor'] ?? {}) as { ID?: string; Attributes?: Record<string, string> }
  const timeNano = typeof raw['timeNano'] === 'number' ? raw['timeNano'] : undefined
  const time = typeof raw['time'] === 'number' ? raw['time'] : undefined

  eventSequence += 1

  return {
    // The engine can emit several events in the same nanosecond, so a local sequence
    // guarantees the id is actually unique for keying.
    id: `${String(timeNano ?? time ?? 0)}-${eventSequence}`,
    type: typeof raw['Type'] === 'string' ? raw['Type'] : 'unknown',
    action: typeof raw['Action'] === 'string' ? raw['Action'] : 'unknown',
    actorId: actor.ID ?? '',
    actorName: actor.Attributes?.['name'],
    timestampMs: timeNano !== undefined ? Math.floor(timeNano / 1e6) : (time ?? 0) * 1000
  }
}

function handleChunk(shared: SharedStream, chunk: Buffer): void {
  shared.buffer += chunk.toString('utf8')

  // The engine emits newline-delimited JSON; the final fragment stays buffered.
  const lines = shared.buffer.split('\n')
  shared.buffer = lines.pop() ?? ''

  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.length === 0) continue
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>
      broadcast(shared, { type: 'event', event: toEngineEvent(parsed) })
    } catch {
      // A malformed frame is skipped rather than killing an otherwise healthy stream.
    }
  }
}

async function openStream(shared: SharedStream): Promise<void> {
  if (client === undefined) {
    broadcast(shared, {
      type: 'error',
      error: {
        category: 'connection',
        kind: 'socket-unreachable',
        messageKey: 'errors.docker.socketUnreachable'
      }
    })
    return
  }

  try {
    const raw = await client.getEvents({})
    const stream = raw as unknown as NodeStream
    shared.stream = stream

    stream.on('data', (chunk) => {
      handleChunk(shared, chunk)
    })
    stream.on('error', (error) => {
      broadcast(shared, { type: 'error', error: toDockerError(error) })
      teardownStream(shared.key)
    })
    stream.on('end', () => {
      broadcast(shared, { type: 'closed' })
      teardownStream(shared.key)
    })

    broadcast(shared, { type: 'open' })
  } catch (cause) {
    const error = toDockerError(cause)
    broadcast(shared, { type: 'error', error })
    for (const subscriptionId of shared.subscribers.keys()) {
      notify({ type: 'failed', subscriptionId, error })
    }
    teardownStream(shared.key)
  }
}

/** Destroys the engine stream and closes every port attached to it. */
function teardownStream(key: string): void {
  const shared = streams.get(key)
  if (shared === undefined || shared.closed) return

  shared.closed = true
  shared.stream?.destroy()
  shared.stream = undefined

  for (const [subscriptionId, port] of shared.subscribers) {
    port.close()
    subscriptionIndex.delete(subscriptionId)
    notify({ type: 'closed', subscriptionId })
  }
  shared.subscribers.clear()
  streams.delete(key)
}

function subscribe(subscriptionId: string, request: StreamRequest, port: MessagePortMain): void {
  const key = streamKey(request)
  port.start()

  let shared = streams.get(key)
  const isNew = shared === undefined

  if (shared === undefined) {
    shared = { key, stream: undefined, subscribers: new Map(), buffer: '', closed: false }
    streams.set(key, shared)
  }

  shared.subscribers.set(subscriptionId, port)
  subscriptionIndex.set(subscriptionId, key)
  notify({ type: 'subscribed', subscriptionId })

  // A renderer that navigates away closes its end; that must release the reference even
  // if no explicit unsubscribe arrives.
  port.on('close', () => {
    unsubscribe(subscriptionId)
  })

  if (isNew) {
    void openStream(shared)
  } else {
    send(port, { type: 'open' })
  }
}

function unsubscribe(subscriptionId: string): void {
  const key = subscriptionIndex.get(subscriptionId)
  if (key === undefined) return

  subscriptionIndex.delete(subscriptionId)
  const shared = streams.get(key)
  if (shared === undefined) return

  const port = shared.subscribers.get(subscriptionId)
  if (port !== undefined) {
    shared.subscribers.delete(subscriptionId)
    try {
      port.close()
    } catch {
      // Already closed by the other side.
    }
  }

  notify({ type: 'closed', subscriptionId })

  // Last subscriber out turns off the engine stream.
  if (shared.subscribers.size === 0) {
    teardownStream(key)
  }
}

function connect(transport: EngineTransport): void {
  client =
    transport.kind === 'unix'
      ? new Docker({ socketPath: transport.socketPath })
      : new Docker({ host: transport.host, port: transport.port, protocol: 'http' })
}

function disconnect(): void {
  for (const key of [...streams.keys()]) {
    teardownStream(key)
  }
  client = undefined
}

parentPort.on('message', (message) => {
  const command = message.data as WorkerCommand
  const port = message.ports[0]

  switch (command.type) {
    case 'connect':
      connect(command.transport)
      notify({ type: 'ready' })
      break
    case 'disconnect':
      disconnect()
      break
    case 'subscribe':
      if (port !== undefined) subscribe(command.subscriptionId, command.request, port)
      break
    case 'unsubscribe':
      unsubscribe(command.subscriptionId)
      break
    case 'shutdown':
      disconnect()
      process.exit(0)
  }
})
