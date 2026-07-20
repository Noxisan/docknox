# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

CLAUDE.md — docknox


Project context for Claude Code. Read this file before making changes.
It defines the mission, architecture, conventions, and hard rules for this repository.

Status: skeleton. Set up the Electron three-process shell, the Docker Engine connection
layer in the main process, and the typed preload bridge first, then grow the domain
services (containers, images, volumes, networks, compose) behind them. Streaming surfaces
(logs, stats, events, exec) are first-class and should be designed in from the start, not
bolted on later.




1. Project Overview

docknox is a cross-platform-capable but Linux-first desktop GUI for managing a local (or
remote) Docker Engine — a lightweight, stable alternative to Docker Desktop on Linux. It
talks to the Docker Engine API directly and gives the operator a fast, native-feeling UI
over containers, images, volumes, networks, and Compose projects, without the resource
overhead and instability people run into with Docker Desktop on Linux.

docknox is a management client, not a runtime. It does not bundle or replace the Docker
Engine (dockerd); it connects to an engine the user already has installed and running. It
uses only the public, documented Docker Engine API and contains no Docker Desktop code.

Core capabilities (target scope)


Containers — list with live status; start / stop / restart / pause / unpause / kill /
remove; inspect; rename; streaming logs (follow, tail, since); interactive exec/terminal;
live stats (CPU / memory / net / block IO); port and mount overview.
Images — list; pull (with progress); build from a Dockerfile/context (with build log);
tag; push; inspect; history; remove; prune dangling/unused.
Volumes — list; create; inspect; remove; prune; show which containers use a volume.
Networks — list; create; inspect; connect/disconnect containers; remove; prune.
Compose — discover and view Compose projects; up / down / start / stop / restart; per-
service status and logs; treat a project as a first-class grouping in the UI.
System — `docker info` / version / disk usage (`df`); live event stream; global prune with
explicit confirmation; connection/context status.
Contexts & connection — connect over the local Unix socket by default; support additional
Docker contexts / remote hosts (incl. rootless sockets) as an explicit, opt-in choice.


docknox is intended to be released as an open-source desktop application, consistent with
the author's other projects (S.A.S, Cyrex, Noxus).




2. Tech Stack

LayerChoiceRuntimeElectron 42LanguageTypeScript 6 (strict: true, no implicit any)UIReact 19Build/develectron-vite 5 (Vite 7) → output to out/Packagingelectron-builder 26└ LinuxAppImage + deb + rpm (Flatpak optional/later)└ macOS/Windowsdmg / nsis — best-effort; Linux is the priority targetNode20 LTS or newerStylingTailwind 4 + CSS variables for themingIconslucide-react

Supporting libraries (recommended defaults — confirm before adding)


Docker client: dockerode in the main process. It wraps the Engine API, negotiates the API
version, and handles the awkward parts (hijacked exec streams, chunked pull/build progress,
demux of stdout/stderr in logs). Alternatively hit the Engine API directly over undici on
the Unix socket — but only if there's a concrete reason to avoid dockerode; note it in the PR.
State: Zustand (renderer) — lightweight, no boilerplate.
Persistence: better-sqlite3 in the main process (saved connections/contexts, UI prefs,
recent projects). docknox does not cache Docker's own state — the engine is the source of truth.
Terminal: xterm.js in the renderer for the exec terminal, fed by a main-side exec stream.
Validation: Zod for all IPC payloads and config schemas.
i18n: i18next + react-i18next (docknox ships multilingual; en/de to start, RTL-aware).


Do not introduce new runtime dependencies without noting the rationale in the PR description.


3. Architecture

docknox follows the standard Electron three-process model with a strict security boundary
between the renderer and the Docker socket. All engine communication lives in the main/worker
side; the renderer is a pure UI and never touches the Docker socket or the network directly.

┌────────────────────────────────────────────────────────────────┐
│                        RENDERER (React 19)                       │
│  UI only. No Node. Never touches the Docker socket.              │
│  Talks to the engine exclusively through the typed preload API.  │
└───────────────▲──────────────────────────────────────┬──────────┘
                │ contextBridge (typed, Zod-validated)  │
┌───────────────┴──────────────────────────────────────▼──────────┐
│                          PRELOAD (bridge)                        │
│  Exposes a minimal, whitelisted, typed API. No raw ipcRenderer.  │
└───────────────▲──────────────────────────────────────┬──────────┘
                │ IPC (validated channels)              │
┌───────────────┴──────────────────────────────────────▼──────────┐
│                         MAIN PROCESS                             │
│  App lifecycle, windows, DB, Docker connection, domain services. │
│  Single owner of the Docker Engine API client (the socket).      │
└───────────────▲──────────────────────────────────────┬──────────┘
                │ MessagePort / structured messages     │
┌───────────────┴──────────────────────────────────────▼──────────┐
│                 STREAM WORKERS (utilityProcess)                  │
│  Long-lived streams: logs, stats, events, exec, build/pull.      │
│  Keep chatty IO off the main thread; forward to renderer.        │
└──────────────────────────────────────────────────────────────────┘

Process responsibilities


Main — window/app lifecycle, SQLite persistence (connections/prefs), the Docker connection
manager (the single owner of the Engine API client), domain services, config, IPC handlers.
Preload — a small, explicit contextBridge surface. No nodeIntegration, no raw
ipcRenderer leakage. Every method is typed and its payload validated.
Renderer — React UI: containers, images, volumes, networks, Compose projects, logs, exec
terminal, settings. Never imports Node modules; never opens the Docker socket.
Stream workers — long-lived, high-volume streams (log follow, stats, `docker events`, exec
attach, pull/build progress) in utilityProcess, so a busy stream never blocks the UI or the
main thread, and a crash never takes down the app.


Streaming rule: request/response calls (list, inspect, start/stop) go through normal IPC and
return a typed Result. Continuous streams are established via a MessagePort per subscription,
tagged with a subscription id, and are always explicitly torn down when the view unmounts.


4. Directory Structure

docknox/
├─ src/
│  ├─ main/                     # Electron main process
│  │  ├─ index.ts               # app entry, window lifecycle
│  │  ├─ ipc/                   # typed IPC handlers (one file per domain)
│  │  ├─ docker/                # Docker Engine integration
│  │  │  ├─ connection.ts       # connection/context manager (owns the client)
│  │  │  ├─ containers.ts       # container domain service
│  │  │  ├─ images.ts           # image domain service (pull/build progress)
│  │  │  ├─ volumes.ts          # volume domain service
│  │  │  ├─ networks.ts         # network domain service
│  │  │  ├─ compose.ts          # Compose project discovery + lifecycle
│  │  │  ├─ system.ts           # info / version / df / events
│  │  │  ├─ exec.ts             # interactive exec + stream hijack
│  │  │  └─ guard/              # DangerGuard: destructive-op confirmation (see §7)
│  │  ├─ db/                    # better-sqlite3 access + migrations
│  │  └─ services/              # settings, updater, logging
│  ├─ preload/
│  │  └─ index.ts               # contextBridge API surface
│  ├─ renderer/
│  │  └─ src/
│  │     ├─ App.tsx
│  │     ├─ pages/
│  │     ├─ features/           # containers · images · volumes · networks · compose · settings
│  │     ├─ components/         # shared UI primitives (incl. terminal, log viewer)
│  │     ├─ hooks/
│  │     ├─ store/              # Zustand stores
│  │     ├─ i18n/               # locales + config
│  │     └─ styles/             # tailwind entry + CSS variable themes
│  └─ shared/                   # types & constants shared across processes
│     ├─ types/                 # Container, Image, Volume, Network, ComposeProject, …
│     └─ ipc-contract.ts        # single source of truth for IPC channel typing
├─ resources/                   # app icons, static assets
├─ tests/                       # unit + integration (+ fixtures)
├─ electron.vite.config.ts
├─ electron-builder.yml
├─ tailwind.config.ts
├─ tsconfig.json                # references node + web configs
├─ package.json
└─ CLAUDE.md

Rule: cross-process types live in src/shared. Never duplicate a type across main and
renderer — import it from shared. In particular, docknox's view models (what the UI shows)
are defined in shared and mapped from the raw Docker API shapes inside the main-side services;
the renderer never sees raw Engine API JSON.


5. Development

bash# install
npm install

# dev (electron-vite: HMR for renderer, reload for main/preload)
npm run dev

# typecheck (must pass with zero errors)
npm run typecheck

# lint / format
npm run lint
npm run format

# tests
npm run test
npm run test:watch

# build -> out/
npm run build

# package current platform
npm run package

# package all configured Linux targets (CI)
npm run dist


Build output goes to out/ (electron-vite). Packaged artefacts go to release/.
npm run typecheck and npm run lint must be clean before any commit.

Local requirement: a running Docker Engine reachable at the default socket
(/var/run/docker.sock) or a configured context. docknox does not start or install the
engine — if the socket is unreachable, the app must degrade gracefully to a clear
"not connected" state, never crash or hang.

Note: better-sqlite3 (and any native deps) build against the system Node and can fail on very
new Node versions; use `npm install --ignore-scripts` for toolchain work
(typecheck/lint/test/build pass without the native build), and rely on electron-rebuild
against Electron's ABI for the packaged app.



6. Docker Integration Layer (Domain Services)

Every area of Docker is exposed through an isolated main-side service with a shared shape.
This keeps each domain composable, individually testable, and keeps raw Engine API details
out of the rest of the app.

tsexport interface DockerService<TView, TAction> {
  /** Snapshot query — maps raw Engine API responses to shared view models. */
  list(ctx: EngineContext): Promise<Result<TView[], DockerError>>;
  inspect(ctx: EngineContext, id: string): Promise<Result<TView, DockerError>>;
  /** Mutations return typed results; destructive ones pass through the DangerGuard. */
  act(ctx: EngineContext, action: TAction): Promise<Result<void, DockerError>>;
}

Service design rules


Services are the only code that talks to the Docker client. Nothing in ipc/, preload,
or the renderer imports dockerode or opens a socket.
Map, don't leak. Each service converts raw Engine API JSON into the shared view model.
The renderer must never depend on the exact Engine API response shape — that's the service's
job to absorb across API versions.
Streams are cancellable and reference-counted. A log/stats/events/exec subscription owns
its stream, forwards frames to the renderer, and tears the stream down on unsubscribe or
window close. No orphaned streams.
Errors are typed, never thrown across the boundary. Distinguish connection errors (socket
down, permission denied) from operation errors (no such container, conflict) so the UI can
react appropriately.
Every service has fixture-based unit tests (recorded Engine API responses → expected view
models) plus integration tests against a real disposable engine where practical.


docknox never fabricates or caches engine state as truth. The Docker Engine is the single
source of truth; docknox reflects it and reacts to `docker events` to stay live.


7. Safety & Permissions (the safety core)

This is the most important subsystem. Treat it as non-negotiable.

Access to the Docker socket is effectively root on the host. A GUI that fires destructive
operations on a click is dangerous. docknox's job is to make power convenient without making
data loss accidental.


DangerGuard is the single choke point every destructive or data-losing operation passes
through. That includes: container remove (esp. with force / running), volume remove, image
remove/prune, network remove, `system prune`, Compose `down --volumes`, and killing
containers. No destructive Engine call is issued without going through it.
Explicit confirmation for destructive ops. The guard requires a typed, unambiguous
confirmation from the UI describing exactly what will be affected (names, counts, and whether
data is destroyed — e.g. "this removes 3 volumes and their data"). Batch/prune operations
enumerate what they will delete before doing it.
Guard rails, not nags. Non-destructive actions (start, stop, restart, pause, logs, inspect)
are frictionless. Reserve confirmation for operations that lose data or state. Over-prompting
trains users to click through — keep the friction where it matters.
Connection is explicit and visible. The active context/host is always shown. Connecting to
a non-default or remote Docker host is an explicit opt-in choice, never silent. Remote hosts
are treated as more sensitive than the local socket.
No hidden background mutations. docknox only performs operations the operator asked for. It
does not auto-prune, auto-pull, or auto-update anything without consent.
Respect least privilege. Prefer connecting to a rootless Docker socket where the user has one.
Never instruct the user to widen socket permissions or add themselves to the docker group as a
"fix" without flagging that it grants root-equivalent access.


When implementing any feature that mutates Docker state, ask: is this destructive or data-
losing, and if so does it pass through the DangerGuard with an accurate, specific confirmation?
If not, it is a bug.


8. Security Architecture (the app itself)

docknox handles sensitive data (socket access, remote-host credentials/TLS certs, container
environment which may contain secrets). Harden the application accordingly.


Electron BrowserWindow: contextIsolation: true, nodeIntegration: false,
sandbox: true, webSecurity: true.
Strict Content-Security-Policy; no remote code in the renderer.
All IPC payloads validated with Zod at the boundary. Reject unknown channels/shapes.
No socket access in the renderer. The Docker client lives only in the main/worker side.
Remote-host credentials and TLS client certs are stored encrypted at rest (OS keychain
where available), never in plaintext config and never sent to the renderer.
Redact by default. Container inspect / env vars frequently contain secrets — never log them,
and mask obvious secret-looking values in the UI unless the user explicitly reveals them.
Disable navigation to arbitrary URLs in the app window; open external links via the shell.
Keep dependencies patched; run npm audit in CI and triage findings.



9. Design Language (UI)

docknox should look like a modern, focused developer tool — dense where the operator needs
density, calm everywhere else. The direction is a deep blue, dark-first interface: cool,
technical, quiet, with colour reserved almost entirely for status. Not a generic dashboard
template, and not a Docker Desktop clone.

Palette — defined once as CSS variables in renderer/src/styles. Components reference the
tokens only; never a raw hex (see §10).

TokenDark (default)Light--surface-base#0B1220 (deep navy, near-black with a blue cast)#F6F8FC--surface-raised#111C2E#FFFFFF--surface-overlay#16243A#EEF2F9--border-subtle#1E2E47#DCE3EF--text-primary#E8EEF9#0D1626--text-muted#8B9CB8#5A6B85--accent#3B82F6 (primary blue — actions, focus, selection)#2563EB--accent-strong#60A5FA (hover/active)#1D4ED8

Status colours are semantic and used sparingly — they are the only place non-blue colour
appears at any size:


running / healthy — emerald (#10B981)
paused — amber (#F59E0B)
exited (clean) — neutral/muted, not red. A stopped container is not an error.
error / unhealthy / OOMKilled — red (#EF4444)
pulling / building / restarting — blue accent with motion, not a static colour


Type — a utility sans for the UI (Inter or the system UI stack) and a real monospace for
everything that is machine output or an identifier: container IDs, image digests, ports,
paths, log lines, exec terminal, env values. JetBrains Mono is the default mono; xterm.js
inherits it so the terminal never looks pasted-in. Set a tight, deliberate scale — most of
the app lives at 13–14px with 11–12px for labels and metadata; don't drift into three
near-identical sizes.

Iconography — lucide-react throughout, at a consistent stroke width and size (16px inline,
20px in nav). Icons are functional, not decorative:


Every resource type has one fixed icon used everywhere (containers, images, volumes,
networks, Compose projects). A container is the same icon in the sidebar, the list, and the
detail header — that consistency is how people navigate.
Row actions (start / stop / restart / logs / terminal / delete) are icon buttons with
tooltips and accessible labels. Destructive actions are visually distinct and never sit
adjacent to a frequent benign action — no delete button next to restart.
Status is an icon plus colour plus text, never colour alone.


Layout — a persistent left sidebar for resource types and the active Docker context, a main
content area, and a detail panel/route for a selected resource. The active context/host is
always visible (see §7); when it's a remote host, that indicator changes appearance so a
remote engine is never mistaken for local.

Density and motion


Lists are compact, sortable, filterable tables — the operator scans dozens of containers,
so favour a tight row height over decorative cards.
Live values (stats, status) update in place. No layout shift, no flashing rows.
Motion is limited to state transitions, progress (pull/build), and micro-interactions.
Log and stat streams never animate — they're already moving.
Respect prefers-reduced-motion. Keyboard focus is always visible, and it uses the accent.


Quality floor — the whole UI is keyboard navigable (lists, actions, dialogs, terminal
escape), meets WCAG AA contrast in both themes, and works down to a small window. Empty
states are an invitation ("No containers running — start one from Images"), not a shrug.
Errors say what happened and what to do about it, in the interface's voice.

RTL — the layout is mirror-safe: use logical properties (inline-start/inline-end), never
left/right. Log output and the terminal stay LTR regardless of UI direction.


10. Coding Conventions


TypeScript: strict: true, no implicit any, no non-null assertions unless justified
with a comment. Prefer discriminated unions over enums for message/action/result kinds.
Naming: PascalCase for types/components, camelCase for values/functions,
SCREAMING_SNAKE_CASE for constants, kebab-case for filenames (except React components,
which are PascalCase.tsx).
React: function components + hooks only. Colocate a feature's components, hooks, and store
slice under renderer/src/features/<feature>/. No business logic in components — call the
preload API or a store action.
Styling: Tailwind 4 utility classes; theme tokens via CSS variables (light/dark + RTL).
No hardcoded hex values in components — reference the theme variables from §9. Every new
surface, status colour, and icon must come from the existing token/icon set; if it genuinely
needs a new token, add it to the token file, don't inline it.
Errors: never swallow. Surface engine errors to the UI as typed results, not thrown
strings. Use a Result<T, E>-style return at process boundaries.
Async: cancellation-aware (AbortSignal) everywhere, especially around streams and pulls.
i18n: no hardcoded user-facing strings — everything goes through i18next.
Comments: explain why, not what. Document any safety-relevant decision inline.



11. Testing


Unit — every domain service against recorded Engine API fixtures (map raw responses →
view models; positive + negative/error cases).
Integration — services against a real, disposable Docker Engine (CI service container or a
gated local run). Exercise the full lifecycle: create → start → logs → exec → stop → remove.
Never run destructive integration tests against a developer's primary engine — use throwaway
resources with a distinct label prefix and clean them up.
DangerGuard — dedicated tests proving no destructive Engine call is issued without a valid
confirmation, and that batch/prune operations enumerate targets correctly.
Streams — tests that subscriptions tear down cleanly and leave no orphaned streams on
unsubscribe or window close.
IPC — validate that malformed payloads are rejected.
Aim for meaningful coverage on the docker services and the DangerGuard specifically; UI
coverage is secondary.



12. Git Workflow (hard rules)


Branching: Gitflow — main (releases), develop (integration),
feature/*, release/*, hotfix/*.
Commits: Conventional Commits — feat:, fix:, chore:, refactor:, docs:,
test:, build:, ci:, perf:. Scope where useful, e.g. feat(docker): add volume prune guard.
Versioning: SemVer, driven by commit types.
Commit authorship — strict:

Claude must NEVER appear as a commit author or co-author.
Do not add Co-Authored-By: Claude ….
Do not add "Generated with Claude Code" or any similar trailer.
Commits are authored solely by the repository owner.



Keep commits focused and atomic; write imperative subject lines ≤ 72 chars.



13. What Claude Code Should / Shouldn't Do

Do


Keep the renderer free of Node and free of any direct Docker socket access.
Route all engine communication through the main-side docker services and the connection manager.
Add new capability as an isolated domain service that maps raw Engine API shapes to shared
view models, with fixtures.
Send every destructive/data-losing operation through the DangerGuard with an accurate,
specific confirmation.
Validate every IPC boundary with Zod; keep shared types in src/shared.
Design streaming surfaces (logs/stats/events/exec) as cancellable, reference-counted
subscriptions from the start.
Follow §9 for anything visual: blue-accented dark-first tokens, lucide icons used
consistently per resource type, colour reserved for status, compact scannable lists.
Run typecheck + lint + test mentally before proposing a diff; keep them green.


Don't


Don't open the Docker socket, spawn `docker`, or talk to a remote host from the renderer or
preload — the main-side services are the only path.
Don't issue destructive Engine calls without passing through the DangerGuard.
Don't auto-prune, auto-pull, auto-update, or otherwise mutate Docker state without explicit
user intent.
Don't leak raw Engine API JSON into the renderer — map to shared view models.
Don't log or expose container secrets / env values by default.
Don't introduce new runtime dependencies silently.
Don't hardcode user-facing strings, colours, or secrets.
Don't add Claude as a commit author/co-author or any AI-generated trailer.



14. Legal & Licensing

docknox is an independent open-source client for the Docker Engine API. It contains no
Docker Desktop or Docker, Inc. proprietary code and does not bundle the Docker Engine — it
connects to an engine the user installs and runs themselves. "Docker" is a trademark of
Docker, Inc.; docknox is an unaffiliated third-party tool and should describe itself that way
(e.g. "a Docker Desktop alternative for Linux", not implying endorsement). Use only the
public, documented Engine API. When in doubt about a feature's safety or misuse potential,
prefer the safer, confirmation-gated design.
