# docknox — improvement log

A running record of autonomous improvement iterations: what changed, why it mattered, and
what is still open. Newest entry first.

## The app, in one paragraph

docknox is a Linux-first Electron desktop client for the Docker Engine API — a lightweight
alternative to Docker Desktop. Three processes: a **main** process that solely owns the
Docker client and every domain service, a **preload** bridge exposing a whitelisted typed
API, and a React **renderer** that never touches Node or the socket. Long-lived streams
(events, logs) run in a `utilityProcess` worker and reach the renderer over a transferred
MessagePort, so chatty IO never crosses the main thread. Every destructive operation is a
*proposal* that must pass the DangerGuard: services hand the guard a plan plus the closure
that would execute it, and only a confirmed single-use token can run that closure.

**Stack:** Electron 42 · TypeScript 6 (strict, `exactOptionalPropertyTypes`) · React 19 ·
electron-vite · Tailwind 4 with CSS-variable theme tokens · Zustand · Zod at every IPC
boundary · i18next (en/de) · dockerode · vitest.

**Sections:** Containers (list, lifecycle, live logs, guarded remove) · Images (list, prune,
pull) · Volumes · Networks · Compose (projects discovered from labels) · System · plus a
Container Wizard that builds multi-service stacks from a bundled catalogue or Docker Hub.

## Working notes

- The engine is the source of truth. Nothing is cached as truth; the UI reacts to
  `docker events` and re-reads.
- "Destroys data" is used sparingly and precisely, so it keeps meaning: volumes always,
  untagged images yes, tagged images no (a pull restores them), networks never.
- Verification pattern that works well here: run the real service against the live engine
  read-only (list + *propose* plans, never confirm), and render the built app through
  Electron with stubbed IPC to check UI. Hidden windows throttle painting — set
  `backgroundThrottling: false` and force `invalidate()` before `capturePage`, or the frame
  lags the DOM.

---

## Iteration 1 — image pull (2026-07-21)

**Why this first:** nothing was broken, so the top item was the most visibly half-finished
feature. The Images empty state promised *"Pull one, or build from a Dockerfile, and it
will appear here"* — but there was no way to pull anything. Meanwhile fully working pull
logic with layer-progress aggregation was sitting unreachable inside the stack builder.

**Changed**

- Extracted `src/main/docker/pull.ts` from `stacks.ts`: `createPullTracker`, `pullImage`,
  and a new `normalizeReference` (a bare `nginx` becomes `nginx:latest`, because pulling
  without a tag fetches every tag in the repository — never what someone typing a name
  means). The stack builder now consumes the shared module.
- `images:pull` channel + `images:pull-progress` event, scoped to the requesting window.
  The Zod schema constrains a reference to a registry path — no whitespace, no shell
  punctuation, bounded length.
- `PullDialog`: reference input, live layer-progress bar, success and error states. It
  offers no cancel button while pulling, because the engine has no cancel call and a button
  that lied would be worse than its absence.
- Images page gains a Pull action in the header, and the empty state now carries the button
  it was describing.

**Verified:** 354 tests (11 new), typecheck, lint, build all clean. Against the live engine:
pulled `mariadb:11.8` (already present, so nothing new was downloaded) — 19 progress frames,
all ratios within 0–1 — and a nonexistent reference correctly returned `not-found` rather
than reporting success. That last case matters: the engine reports pull failures *inside*
the stream rather than by rejecting the request, so an implementation that resolved on the
initial call would claim success for a pull that never happened.

**Next up (in priority order)**

1. **Exec terminal** — the last major streaming surface. xterm.js is already in the stack
   for it, and the worker plumbing (MessagePort per subscription) is built. Highest
   remaining user value.
2. **Container stats** — CPU/memory/net/block IO, same worker pattern as logs.
3. **Persistence** — `better-sqlite3` for saved connections and UI prefs; declared in the
   architecture, currently unused, so preferences do not survive a restart.
4. **Wizard create path against a real engine** — every other feature has been exercised
   against the live daemon read-only, but creating containers needs explicit consent.
