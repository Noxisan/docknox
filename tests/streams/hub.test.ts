import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WebContents } from 'electron'

/**
 * Stream teardown (§6, §11).
 *
 * The invariant is that a subscription cannot outlive the thing that asked for it. These
 * tests drive the hub against a fake worker and assert that every exit path — explicit
 * unsubscribe, window close, navigation, worker death — leaves nothing registered.
 */

const posted: { command: unknown; transfer: unknown[] }[] = []
const workerHandlers = new Map<string, (payload: never) => void>()
const killed = vi.fn()

vi.mock('electron', () => {
  class FakePort {
    close = vi.fn()
  }

  return {
    MessageChannelMain: class {
      port1 = new FakePort()
      port2 = new FakePort()
    },
    utilityProcess: {
      fork: () => ({
        postMessage: (command: unknown, transfer: unknown[] = []) => {
          posted.push({ command, transfer })
        },
        kill: killed,
        on: (event: string, handler: (payload: never) => void) => {
          workerHandlers.set(event, handler)
        }
      })
    }
  }
})

const { StreamHub } = await import('../../src/main/streams/hub')

function fakeWebContents(id: number): WebContents {
  return { id, postMessage: vi.fn() } as unknown as WebContents
}

const transport = { kind: 'unix', socketPath: '/var/run/docker.sock' } as const
const request = { kind: 'events' } as const

const ID_A = '11111111-1111-4111-8111-111111111111'
const ID_B = '22222222-2222-4222-8222-222222222222'

describe('StreamHub', () => {
  let hub: InstanceType<typeof StreamHub>

  beforeEach(() => {
    posted.length = 0
    workerHandlers.clear()
    killed.mockClear()
    hub = new StreamHub()
  })

  it('refuses to subscribe when no worker is running', () => {
    const result = hub.subscribe(fakeWebContents(1), ID_A, request)

    expect(result.ok).toBe(false)
    expect(hub.activeCount()).toBe(0)
  })

  it('connects the worker on start', () => {
    hub.start(transport)

    expect(posted[0]?.command).toEqual({ type: 'connect', transport })
  })

  it('registers a subscription and hands both ends out', () => {
    hub.start(transport)
    const webContents = fakeWebContents(1)
    const result = hub.subscribe(webContents, ID_A, request)

    expect(result.ok).toBe(true)
    expect(hub.activeCount()).toBe(1)

    // One port to the worker, the other transferred to the renderer.
    const subscribeCall = posted.find((p) => (p.command as { type: string }).type === 'subscribe')
    expect(subscribeCall?.transfer).toHaveLength(1)
    expect(webContents.postMessage).toHaveBeenCalledWith(
      'streams:port',
      { subscriptionId: ID_A },
      expect.any(Array)
    )
  })

  it('rejects a duplicate subscription id', () => {
    hub.start(transport)
    hub.subscribe(fakeWebContents(1), ID_A, request)
    const duplicate = hub.subscribe(fakeWebContents(1), ID_A, request)

    expect(duplicate.ok).toBe(false)
    expect(hub.activeCount()).toBe(1)
  })

  it('tells the worker to tear down on unsubscribe', () => {
    hub.start(transport)
    hub.subscribe(fakeWebContents(1), ID_A, request)
    hub.unsubscribe(ID_A)

    expect(hub.activeCount()).toBe(0)
    expect(posted.map((p) => p.command)).toContainEqual({
      type: 'unsubscribe',
      subscriptionId: ID_A
    })
  })

  it('ignores unsubscribing something that was never registered', () => {
    hub.start(transport)
    hub.unsubscribe(ID_B)

    expect(posted.map((p) => (p.command as { type: string }).type)).not.toContain('unsubscribe')
  })

  it('releases every subscription belonging to a closed window', () => {
    hub.start(transport)
    hub.subscribe(fakeWebContents(1), ID_A, request)
    hub.subscribe(fakeWebContents(2), ID_B, request)
    expect(hub.activeCount()).toBe(2)

    hub.releaseFor(1)

    expect(hub.activeCount()).toBe(1)
    expect(posted.map((p) => p.command)).toContainEqual({
      type: 'unsubscribe',
      subscriptionId: ID_A
    })
  })

  it('drops subscriptions when the worker dies', () => {
    hub.start(transport)
    hub.subscribe(fakeWebContents(1), ID_A, request)

    workerHandlers.get('exit')?.(undefined as never)

    // Nothing may look alive once the process that served it is gone.
    expect(hub.activeCount()).toBe(0)
  })

  it('drops a subscription the worker reports as closed', () => {
    hub.start(transport)
    hub.subscribe(fakeWebContents(1), ID_A, request)

    workerHandlers.get('message')?.({ type: 'closed', subscriptionId: ID_A } as never)

    expect(hub.activeCount()).toBe(0)
  })

  it('clears everything on stop', () => {
    hub.start(transport)
    hub.subscribe(fakeWebContents(1), ID_A, request)
    hub.stop()

    expect(hub.activeCount()).toBe(0)
    expect(killed).toHaveBeenCalled()
  })

  it('does not leak subscriptions across a restart', () => {
    hub.start(transport)
    hub.subscribe(fakeWebContents(1), ID_A, request)

    hub.start(transport)

    expect(hub.activeCount()).toBe(0)
  })
})
