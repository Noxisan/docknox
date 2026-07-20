import { describe, expect, it } from 'vitest'
import { contentSecurityPolicy } from '../../src/main/security/csp'

/**
 * CSP regression guard (§8, §11).
 *
 * Dev needs `script-src 'unsafe-inline'` for Vite's react-refresh preamble. That exemption
 * is exactly the kind of thing that quietly leaks into a shipped build, so the production
 * policy is asserted directly rather than trusted.
 */

function directive(policy: string, name: string): string {
  const found = policy.split('; ').find((part) => part.startsWith(`${name} `))
  if (found === undefined) throw new Error(`Missing directive: ${name}`)
  return found
}

const production = contentSecurityPolicy({ isDev: false })
const development = contentSecurityPolicy({ isDev: true })

describe('production policy', () => {
  it('allows no inline scripts', () => {
    expect(directive(production, 'script-src')).toBe("script-src 'self'")
    expect(production).not.toContain("script-src 'self' 'unsafe-inline'")
  })

  it('never reaches localhost', () => {
    expect(production).not.toContain('localhost')
    expect(production).not.toContain('ws://')
    expect(directive(production, 'connect-src')).toBe("connect-src 'self'")
  })

  it('permits no remote origins at all', () => {
    expect(production).not.toMatch(/https?:\/\/(?!\s)/)
    expect(production).not.toContain('*')
  })

  it('locks down the dangerous directives', () => {
    expect(production).toContain("default-src 'self'")
    expect(production).toContain("object-src 'none'")
    expect(production).toContain("frame-src 'none'")
    expect(production).toContain("base-uri 'none'")
    expect(production).toContain("form-action 'none'")
  })

  it('still allows the data: URIs images and fonts are inlined as', () => {
    expect(directive(production, 'img-src')).toBe("img-src 'self' data:")
    expect(directive(production, 'font-src')).toBe("font-src 'self' data:")
  })
})

describe('development policy', () => {
  // Without this the react-refresh preamble is blocked and the window renders empty.
  it('allows the inline react-refresh preamble', () => {
    expect(directive(development, 'script-src')).toContain("'unsafe-inline'")
  })

  it('allows the HMR websocket back to the dev server', () => {
    expect(directive(development, 'connect-src')).toContain('ws://localhost:*')
  })

  it('loosens nothing beyond scripts and connections', () => {
    const relaxed = ['script-src', 'connect-src']
    for (const name of [
      'default-src',
      'object-src',
      'frame-src',
      'base-uri',
      'form-action',
      'img-src',
      'font-src',
      'style-src'
    ]) {
      expect(relaxed).not.toContain(name)
      expect(directive(development, name)).toBe(directive(production, name))
    }
  })
})

describe('both policies', () => {
  it('allow inline styles, which Tailwind and Vite both require', () => {
    expect(directive(production, 'style-src')).toContain("'unsafe-inline'")
    expect(directive(development, 'style-src')).toContain("'unsafe-inline'")
  })

  it('are well-formed directive lists', () => {
    for (const policy of [production, development]) {
      expect(policy.split('; ').every((part) => part.trim().length > 0)).toBe(true)
      expect(policy).not.toContain(';;')
    }
  })
})
