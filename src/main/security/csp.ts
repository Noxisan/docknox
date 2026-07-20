/**
 * Content-Security-Policy construction (§8).
 *
 * Kept as a pure function so the production policy can be asserted in tests. It is the one
 * place the renderer's privileges are defined, and it is easy to loosen it for a dev-only
 * reason and never notice the packaged app inherited the hole — so the difference between
 * the two modes is tested rather than assumed.
 */

export interface CspOptions {
  /** True for `electron-vite dev`; never true in a packaged build. */
  readonly isDev: boolean
}

export function contentSecurityPolicy({ isDev }: CspOptions): string {
  // @vitejs/plugin-react injects the react-refresh preamble as an inline <script>. Without
  // an inline allowance it is blocked, `$RefreshReg$` stays undefined, and the first
  // transformed module throws — an empty window. Dev only; production stays strict.
  const script = isDev ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'"

  // The HMR client needs its websocket back to the dev server.
  const connect = isDev
    ? "connect-src 'self' ws://localhost:* http://localhost:*"
    : "connect-src 'self'"

  return [
    "default-src 'self'",
    script,
    // Tailwind and Vite inject styles at runtime; this one applies in both modes.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    connect,
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    "form-action 'none'"
  ].join('; ')
}
