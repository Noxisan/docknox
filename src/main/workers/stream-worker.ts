import Docker from 'dockerode'
import type { MessagePortMain } from 'electron'
import type { EngineTransport } from '@shared/types/engine'
import type {
  StreamFrame,
  StreamInput,
  StreamRequest,
  WorkerCommand,
  WorkerNotice
} from '@shared/types/stream'
import { toDockerError } from '../docker/errors'
import { selectShell } from '../streams/exec'
import {
  createEventDecoder,
  createExecDecoder,
  createLogDecoder,
  createStatsDecoder,
  type FrameDecoder
} from '../streams/decoders'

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

/** The slice of dockerode's exec handle this worker uses. */
interface ExecHandle {
  start(options: object): Promise<unknown>
  inspect(): Promise<unknown>
  resize(options: { w: number; h: number }): Promise<unknown>
}

/** An exec session also accepts keystrokes and terminal resizes. */
interface ExecSession {
  write(data: string): void
  resize(cols: number, rows: number): Promise<void>
  exitCode(): Promise<number | undefined>
}

interface SharedStream {
  readonly key: string
  readonly request: StreamRequest
  stream: NodeStream | undefined
  decoder: FrameDecoder | undefined
  /** Present only for exec, which is the one stream the renderer can write to. */
  session: ExecSession | undefined
  readonly subscribers: Map<string, MessagePortMain>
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

/**
 * Which subscribers may share one engine stream.
 *
 * Events and stats are broadcasts: every watcher wants the same samples from the moment
 * they attach, so one engine connection serves all of them. Logs are not — a viewer opening
 * a log stream expects its own `tail` of history replayed, which a stream already in flight
 * cannot give it. So log streams are keyed per subscription and never shared.
 */
function streamKey(subscriptionId: string, request: StreamRequest): string {
  switch (request.kind) {
    case 'events':
      return 'events'
    case 'stats':
      return `stats:${request.containerId}`
    case 'logs':
    case 'exec':
      // Logs replay their own tail, and an exec session is one person's shell — sharing
      // either would hand a subscriber someone else's stream.
      return `${request.kind}:${subscriptionId}`
  }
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

function broadcastAll(shared: SharedStream, frames: readonly StreamFrame[]): void {
  for (const frame of frames) broadcast(shared, frame)
}

/**
 * Runs a throwaway command with a candidate shell and reports its exit code.
 *
 * Non-interactive on purpose: it must finish on its own so the exit code is readable,
 * where an interactive session would sit waiting for input that never comes.
 */
async function probeShell(
  container: { exec(options: object): Promise<ExecHandle> },
  shell: string
): Promise<number | undefined> {
  const exec = await container.exec({
    Cmd: [shell, '-c', 'exit 0'],
    AttachStdout: true,
    AttachStderr: true
  })

  const stream = (await exec.start({})) as unknown as NodeJS.ReadableStream
  await new Promise<void>((resolve) => {
    stream.on('end', resolve)
    stream.on('close', resolve)
    // Drained rather than read: the probe cares about the exit code, not the output.
    stream.resume()
  })

  const inspected = (await exec.inspect()) as { ExitCode?: number | null }
  return typeof inspected.ExitCode === 'number' ? inspected.ExitCode : undefined
}

/** Opens the engine stream for a request and builds the decoder that matches its wire format. */
async function openEngineStream(
  engine: Docker,
  request: StreamRequest
): Promise<{
  stream: NodeStream
  decoder: FrameDecoder
  session?: ExecSession
  /** Sent alongside `open`, for streams that have something to say about themselves. */
  openFrame?: StreamFrame
}> {
  if (request.kind === 'events') {
    const raw = await engine.getEvents({})
    return { stream: raw as unknown as NodeStream, decoder: createEventDecoder() }
  }

  if (request.kind === 'exec') {
    const container = engine.getContainer(request.containerId)

    const shell = await selectShell(request.shells, (candidate) => probeShell(container, candidate))

    // A TTY is what makes this a terminal rather than a pipe: it gives the process a
    // controlling terminal, so shells prompt, editors draw, and Ctrl-C reaches the child.
    const exec = await container.exec({
      Cmd: [shell],
      AttachStdin: true,
      AttachStdout: true,
      AttachStderr: true,
      Tty: true
    })

    const stream = (await exec.start({
      hijack: true,
      stdin: true,
      Tty: true
    })) as unknown as NodeStream & { write(data: string): void }

    await exec.resize({ w: request.cols, h: request.rows })

    return {
      stream,
      decoder: createExecDecoder(),
      openFrame: { type: 'exec-ready', shell },
      session: {
        write: (data) => {
          stream.write(data)
        },
        resize: async (cols, rows) => {
          await exec.resize({ w: cols, h: rows })
        },
        exitCode: async () => {
          const inspected = (await exec.inspect()) as { ExitCode?: number | null }
          return typeof inspected.ExitCode === 'number' ? inspected.ExitCode : undefined
        }
      }
    }
  }

  if (request.kind === 'stats') {
    // `stream: true` keeps the engine sampling roughly once a second until we let go.
    const raw = await engine.getContainer(request.containerId).stats({ stream: true })
    return { stream: raw as unknown as NodeStream, decoder: createStatsDecoder() }
  }

  const container = engine.getContainer(request.containerId)
  // Whether output is multiplexed depends on the container's TTY setting, so the decoder
  // cannot be chosen until the engine has told us which shape to expect.
  const inspected = (await container.inspect()) as { Config?: { Tty?: boolean } }
  const tty = inspected.Config?.Tty === true

  const raw = await container.logs({
    follow: true,
    stdout: true,
    stderr: true,
    tail: request.tail,
    timestamps: true
  })

  return { stream: raw as unknown as NodeStream, decoder: createLogDecoder({ tty }) }
}

async function openStream(shared: SharedStream): Promise<void> {
  const engine = client
  if (engine === undefined) {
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
    const { stream, decoder, session, openFrame } = await openEngineStream(engine, shared.request)

    // The last subscriber may have left while the engine was being asked; nothing should
    // be attached to a stream nobody is listening to.
    if (shared.closed || shared.subscribers.size === 0) {
      stream.destroy()
      return
    }

    shared.stream = stream
    shared.decoder = decoder
    shared.session = session

    stream.on('data', (chunk) => {
      broadcastAll(shared, decoder.push(chunk))
    })
    stream.on('error', (error) => {
      broadcast(shared, { type: 'error', error: toDockerError(error) })
      teardownStream(shared.key)
    })
    stream.on('end', () => {
      // A container that exits ends its log stream; the tail of a partial line is still
      // real output and must not be swallowed by teardown.
      broadcastAll(shared, decoder.flush())

      if (session === undefined) {
        broadcast(shared, { type: 'closed' })
        teardownStream(shared.key)
        return
      }

      // An exec session's exit code is only readable once the stream is done, and it is
      // the one thing the operator wants after a command ends.
      void session
        .exitCode()
        .then((exitCode) => {
          broadcast(shared, { type: 'exec-exit', exitCode })
        })
        .finally(() => {
          broadcast(shared, { type: 'closed' })
          teardownStream(shared.key)
        })
    })

    broadcast(shared, { type: 'open' })
    if (openFrame !== undefined) broadcast(shared, openFrame)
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
  shared.decoder = undefined
  shared.session = undefined

  for (const [subscriptionId, port] of shared.subscribers) {
    port.close()
    subscriptionIndex.delete(subscriptionId)
    notify({ type: 'closed', subscriptionId })
  }
  shared.subscribers.clear()
  streams.delete(key)
}

function subscribe(subscriptionId: string, request: StreamRequest, port: MessagePortMain): void {
  const key = streamKey(subscriptionId, request)
  port.start()

  let shared = streams.get(key)
  const isNew = shared === undefined

  if (shared === undefined) {
    shared = {
      key,
      request,
      stream: undefined,
      decoder: undefined,
      session: undefined,
      subscribers: new Map(),
      closed: false
    }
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

  port.on('message', (message) => {
    const input = message.data as StreamInput
    const session = streams.get(key)?.session
    // Input on any other kind of stream is silently dropped: a read-only stream stays
    // read-only no matter what the renderer posts at it.
    if (session === undefined) return

    if (input.type === 'input') session.write(input.data)
    else void session.resize(input.cols, input.rows)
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
