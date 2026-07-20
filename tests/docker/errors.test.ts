import { describe, expect, it } from 'vitest'
import { connectionError, toDockerError } from '../../src/main/docker/errors'

/**
 * The connection/operation split drives whether the whole app degrades or a single action
 * fails, so it is pinned explicitly here (§6).
 */
describe('toDockerError', () => {
  it('classifies a missing socket as a connection error', () => {
    const error = toDockerError(Object.assign(new Error('connect ENOENT'), { code: 'ENOENT' }))

    expect(error.category).toBe('connection')
    expect(error.kind).toBe('socket-unreachable')
    expect(error.messageKey).toBe('errors.docker.socketUnreachable')
  })

  it('classifies socket permission failures as connection errors', () => {
    expect(toDockerError({ code: 'EACCES' }).kind).toBe('permission-denied')
    expect(toDockerError({ code: 'EACCES' }).category).toBe('connection')
  })

  it('classifies a timeout as a connection error', () => {
    expect(toDockerError({ code: 'ETIMEDOUT' }).kind).toBe('timeout')
  })

  it('classifies engine 404s as operation errors', () => {
    const error = toDockerError({ statusCode: 404, json: { message: 'No such container: abc' } })

    expect(error.category).toBe('operation')
    expect(error.kind).toBe('not-found')
    expect(error.statusCode).toBe(404)
    expect(error.detail).toBe('No such container: abc')
  })

  it('classifies engine 409s as conflicts', () => {
    expect(toDockerError({ statusCode: 409 }).kind).toBe('conflict')
  })

  it('classifies engine 5xx as an engine error', () => {
    expect(toDockerError({ statusCode: 500 }).kind).toBe('engine-error')
    expect(toDockerError({ statusCode: 500 }).category).toBe('operation')
  })

  it('prefers the errno classification over the status code', () => {
    // A socket-level failure is what actually happened; any status is incidental.
    expect(toDockerError({ code: 'ECONNREFUSED', statusCode: 404 }).kind).toBe('socket-unreachable')
  })

  it('falls back to unknown for unrecognised causes', () => {
    const error = toDockerError('something odd')

    expect(error.kind).toBe('unknown')
    expect(error.category).toBe('operation')
    expect(error.detail).toBeUndefined()
  })

  it('caps oversized engine messages so they cannot flood logs', () => {
    const error = toDockerError({ message: 'x'.repeat(1000) })

    expect(error.detail).toBeDefined()
    expect(error.detail?.length).toBeLessThanOrEqual(301)
  })
})

describe('connectionError', () => {
  it('always produces a connection-category error', () => {
    const error = connectionError('tls-required', 'certs missing')

    expect(error.category).toBe('connection')
    expect(error.detail).toBe('certs missing')
  })

  it('omits the detail key entirely when none is given', () => {
    expect('detail' in connectionError('timeout')).toBe(false)
  })
})
