import { describe, expect, it } from 'vitest'
import {
  autoConnectCandidate,
  discoverContexts,
  parseDockerHost,
  type ContextDiscoveryDeps
} from '../../src/main/docker/contexts'

function deps(env: NodeJS.ProcessEnv, present: readonly string[]): ContextDiscoveryDeps {
  return { env, exists: (path) => present.includes(path) }
}

describe('parseDockerHost', () => {
  it('parses unix socket URLs', () => {
    expect(parseDockerHost('unix:///var/run/docker.sock')).toEqual({
      kind: 'unix',
      socketPath: '/var/run/docker.sock'
    })
  })

  it('parses a bare socket path', () => {
    expect(parseDockerHost('/run/user/1000/docker.sock')).toEqual({
      kind: 'unix',
      socketPath: '/run/user/1000/docker.sock'
    })
  })

  it('parses tcp hosts and defaults the port', () => {
    expect(parseDockerHost('tcp://10.0.0.5')).toEqual({
      kind: 'tcp',
      host: '10.0.0.5',
      port: 2375,
      tls: false
    })
    expect(parseDockerHost('tcp://10.0.0.5:2376')).toEqual({
      kind: 'tcp',
      host: '10.0.0.5',
      port: 2376,
      tls: false
    })
  })

  it('marks https hosts as requiring TLS', () => {
    expect(parseDockerHost('https://engine.example.com')).toEqual({
      kind: 'tcp',
      host: 'engine.example.com',
      port: 2376,
      tls: true
    })
  })

  it('rejects transports docknox cannot serve', () => {
    expect(parseDockerHost('ssh://user@host')).toBeUndefined()
    expect(parseDockerHost('nonsense')).toBeUndefined()
  })
})

describe('discoverContexts', () => {
  it('finds the default local socket', () => {
    const contexts = discoverContexts(deps({}, ['/var/run/docker.sock']))

    expect(contexts).toHaveLength(1)
    expect(contexts[0]?.id).toBe('default')
    expect(contexts[0]?.isLocal).toBe(true)
    expect(contexts[0]?.isRootless).toBe(false)
  })

  it('lists a rootless socket first, as the least-privileged option', () => {
    const contexts = discoverContexts(
      deps({ XDG_RUNTIME_DIR: '/run/user/1000' }, [
        '/run/user/1000/docker.sock',
        '/var/run/docker.sock'
      ])
    )

    expect(contexts.map((c) => c.id)).toEqual(['rootless', 'default'])
    expect(contexts[0]?.isRootless).toBe(true)
  })

  it('returns nothing when no engine is present', () => {
    expect(discoverContexts(deps({}, []))).toEqual([])
  })

  it('offers a remote DOCKER_HOST as a context', () => {
    const contexts = discoverContexts(deps({ DOCKER_HOST: 'tcp://10.0.0.5:2376' }, []))

    expect(contexts).toHaveLength(1)
    expect(contexts[0]?.id).toBe('docker-host')
    expect(contexts[0]?.isLocal).toBe(false)
  })

  it('does not list the same socket twice', () => {
    const contexts = discoverContexts(
      deps({ DOCKER_HOST: 'unix:///var/run/docker.sock' }, ['/var/run/docker.sock'])
    )

    expect(contexts).toHaveLength(1)
  })

  it('ignores a DOCKER_HOST it cannot serve', () => {
    expect(discoverContexts(deps({ DOCKER_HOST: 'ssh://box' }, []))).toEqual([])
  })
})

describe('autoConnectCandidate', () => {
  it('picks a local unix socket', () => {
    const contexts = discoverContexts(deps({}, ['/var/run/docker.sock']))

    expect(autoConnectCandidate(contexts)?.id).toBe('default')
  })

  it('prefers the rootless socket when both are available', () => {
    const contexts = discoverContexts(
      deps({ XDG_RUNTIME_DIR: '/run/user/1000' }, [
        '/run/user/1000/docker.sock',
        '/var/run/docker.sock'
      ])
    )

    expect(autoConnectCandidate(contexts)?.id).toBe('rootless')
  })

  // §7: connecting to a remote engine is always an explicit, opt-in choice. A DOCKER_HOST
  // pointing at a remote daemon must never cause docknox to dial it on startup.
  it('never auto-connects to a remote engine', () => {
    const contexts = discoverContexts(deps({ DOCKER_HOST: 'tcp://10.0.0.5:2376' }, []))

    expect(contexts).toHaveLength(1)
    expect(autoConnectCandidate(contexts)).toBeUndefined()
  })

  it('never auto-connects to a TLS engine', () => {
    const contexts = discoverContexts(deps({ DOCKER_HOST: 'https://engine.example.com' }, []))

    expect(autoConnectCandidate(contexts)).toBeUndefined()
  })
})
