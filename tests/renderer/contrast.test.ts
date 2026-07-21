import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Contrast floor (§9 — WCAG AA in both themes).
 *
 * This exists because eyeballing a theme does not work. The light palette shipped looking
 * fine and measured 2.0:1 for its amber and 2.4:1 for its emerald, because the status
 * colours were tuned against a near-black background and never restated for white. Nothing
 * in a type checker or a screenshot catches that; arithmetic does.
 */

const TOKENS = readFileSync(join(process.cwd(), 'src/renderer/src/styles/tokens.css'), 'utf8')

/** Pulls the custom properties out of one CSS block. */
function readTheme(selector: string): Record<string, string> {
  const start = TOKENS.indexOf(selector)
  expect(start, `${selector} should exist in tokens.css`).toBeGreaterThan(-1)

  const block = TOKENS.slice(start, TOKENS.indexOf('}', start))
  const values: Record<string, string> = {}

  for (const match of block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)) {
    const [, name, value] = match
    if (name !== undefined && value !== undefined) values[name] = value
  }

  return values
}

function channel(value: number): number {
  const c = value / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function luminance(hex: string): number {
  const h = hex.replace('#', '')
  const [r, g, b] = [0, 2, 4].map((offset) => Number.parseInt(h.slice(offset, offset + 2), 16))
  return 0.2126 * channel(r ?? 0) + 0.7152 * channel(g ?? 0) + 0.0722 * channel(b ?? 0)
}

export function contrast(foreground: string, background: string): number {
  const a = luminance(foreground)
  const b = luminance(background)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

/** docknox runs at 11–14px throughout, so the large-text allowance never applies (§9). */
const AA_NORMAL_TEXT = 4.5

const SURFACES = ['surface-base', 'surface-raised', 'surface-overlay'] as const

/** Every colour the interface renders text in. */
const FOREGROUNDS = [
  'text-primary',
  'text-muted',
  'accent',
  'status-running',
  'status-paused',
  'status-error'
] as const

describe('contrast', () => {
  it('computes a known ratio correctly', () => {
    // Black on white is the textbook 21:1; a sanity check on the maths itself.
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 1)
    expect(contrast('#ffffff', '#ffffff')).toBeCloseTo(1, 5)
  })
})

describe.each([
  ['dark', ':root {'],
  ['light', ":root[data-theme='light'] {"]
])('%s theme', (themeName, selector) => {
  const dark = readTheme(':root {')
  // The light block only overrides what differs, so anything absent falls back to dark.
  const theme = themeName === 'dark' ? dark : { ...dark, ...readTheme(selector) }

  it('defines every surface and foreground', () => {
    for (const token of [...SURFACES, ...FOREGROUNDS]) {
      expect(theme[token], `${token} in ${themeName}`).toBeDefined()
    }
  })

  it.each(FOREGROUNDS)('renders %s legibly on every surface', (foreground) => {
    for (const surface of SURFACES) {
      const fg = theme[foreground]
      const bg = theme[surface]
      if (fg === undefined || bg === undefined) throw new Error('missing token')

      const ratio = contrast(fg, bg)
      expect(
        ratio,
        `${foreground} on ${surface} in ${themeName} is ${ratio.toFixed(2)}:1`
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT)
    }
  })
})
