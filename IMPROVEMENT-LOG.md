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
- Better still: a harness that `require`s the *built* `out/main/index.js` inside an Electron
  process, waits for the app's own window, and captures it. No IPC stub can drift from the
  real bridge, and the screenshot is the shipped app.
- **Do not judge a colour from a screenshot.** Reading the light-theme captures, the title
  bar looked dark navy against a light page and the wizard looked dark throughout; measuring
  the pixels showed both were `#ffffff`. Two phantom bugs, one of which would have been
  "fixed" into a real one. Sample the pixel.

---

## Iteration 31 — the panel header keeps up with a rename (2026-07-22)

**Why this:** a loose end from iteration 25, logged and left three times. Renaming a container
updated the identity row but not the detail panel's own title bar — which took its text from the
`containerName` prop, the name the panel was *opened* with. So a rename left the header naming
something that no longer existed until the panel was reopened. Small, but it is exactly the kind
of stale-truth the app is otherwise careful to avoid (the engine is the source of truth, §6).

**The fix.** The header title and the panel's aria-label now come from `detail?.name` — the
engine's current name, which the rename already writes back into `detail` on success — and fall
back to the prop only until the first inspect lands, so there is no flash of an empty title. One
derived value, used in both places.

**Verified:** typecheck, lint, 522 tests, build all clean. Pure renderer wiring; the rename
service and IPC were already covered in iteration 25, so no new test — the change only routes the
name that is already correct into the two spots that were still showing the old one. Test count
holds at 522.

**Next up**

1. **A DOM test setup** (happy-dom + testing-library) — still the clearest coverage gap and still
   an owner-review call; six dialogs and the rename edit remain tested only at their edges.
2. **Volume / network inspect** — the remaining read-only §1 verbs; the two resources without a
   details view.
3. **A shared dialog shell** — the six dialogs repeat the same `<dialog>` open/close effect and
   header; a `Modal` primitive would remove it, but it touches all six at once and wants runtime
   verification (see item 1) before it is safe to attempt.

---

## Iteration 30 — an image's build history (2026-07-22)

**Why this:** the last read-only image verb from §1, and the one that answers "why is this
image 900 MB?" — `docker history` shows the layers and what each cost. Images had no detail
view at all, so this is also their first. Read-only, so it opens straight into a list with no
actions and no guard.

**Map, don't leak — including the command (§6).** The engine records each layer's literal
builder step, which for a Dockerfile is wrapped in shell noise: `/bin/sh -c #(nop)  CMD [...]`
is really just `CMD [...]`, and `/bin/sh -c apt-get update` is a `RUN`. A pure
`cleanHistoryCommand` unwraps both so a layer reads like the Dockerfile line that produced it;
the view model is display-ready and the renderer never sees the raw form. A metadata-only layer
(zero filesystem bytes) is mapped through the same shape and dimmed in the list, so the layers
that actually cost space stand out.

**The shape.** An `ImageHistoryLayer` and `RawHistoryLayer` in the service, an `images:history`
channel taking `{imageId}` and returning the mapped layers, a `history()` service method over
`getImage(id).history()`, the preload method and handler, a `History` row action, and a
scrollable dialog listing layers newest-first with size, command and age. i18n `images.history.*`
plus `images.actions.history`, en + de.

**Verified:** 522 tests (8 new — `cleanHistoryCommand` for both wrappers and a clean command,
`mapHistoryLayer` unit conversion and defaults, the service maps newest-first and reports a
failure, and the IPC schema accepts/rejects), typecheck, lint, build all clean. No new
dependency.

With this the image verbs from §1 that don't need a registry push or a build context — list,
pull, tag, history, remove, prune — are all in. Push and build remain (both need credentials or
a streamed context; larger, and worth their own passes).

**Next up**

1. **A DOM test setup** (happy-dom + testing-library) — six dialogs and two inline edits now,
   covered only at their service/IPC edges. Still the clearest gap; still an owner-review call
   (dev dependencies + vitest config), logged not taken.
2. **Reflect a rename in the panel header** — small, still open from iteration 25.
3. **Volume / network inspect** — the remaining read-only §1 verbs; a details view for the two
   resources that still have none.

---

## Iteration 29 — tag an image (2026-07-22)

**Why this:** an image verb from §1 with no implementation, and the natural companion to pull —
you pull `postgres:16`, then you want it under `db:current` to push or to pin. Non-destructive:
a tag is a second name for the same image, nothing copied or removed, so no guard.

**One reuse worth noting.** The image-reference grammar the pull channel validated inline was
lifted into a shared `imageReferenceSchema` and now backs both pull and tag — one definition of
what a reference may look like, rather than two that could drift. The service reuses the existing
`parseImageRef` to split `repo:tag`, and a new `operationError` helper lets it reject a reference
that passes the transport grammar but is not a usable `repo:tag` (a trailing colon, say) *before*
the engine is touched — surfaced with the existing `invalid-request` message, so no new error
string.

**The shape.** An `ImageTagRequest` in shared, an `images:tag` channel validated as
`{imageId, reference}`, a service `tag()` over `getImage(id).tag({repo, tag})`, the preload method
and handler, a Tag action on each image row, and a dialog that names the image it is tagging and
validates the reference live. i18n `images.tag.*` plus `images.actions.tag`, en + de. The target
is fixed by id, so tagging never depends on which of an image's existing names the row showed.

**Verified:** 514 tests (6 new — tag splits the reference, defaults a bare repo to `:latest`,
rejects an unparseable reference without calling the engine, and reports a conflict; IPC accept +
reject), typecheck, lint, build all clean. No new dependency.

**Next up**

1. **A DOM test setup** (happy-dom + testing-library) — five dialogs and two inline edits now,
   all tested only at their service/IPC edges. The clearest remaining coverage gap; still an
   owner-review call (new dev dependencies + vitest config), logged not taken.
2. **Reflect a rename in the panel header** — small, still open from iteration 25.
3. **Image history** — the last read-only §1 image verb without a view; needs a service call and
   a panel, larger than tag.

---

## Iteration 28 — connect and disconnect containers on a network (2026-07-22)

**Why this:** the last network verb from §1, and the first that is neither a pure create nor a
guarded remove — it needs a picker, because the operator is choosing *which* container joins or
leaves. With that, networks can be created, connected, disconnected, removed and pruned: the
whole §1 network surface.

**Frictionless by design (§7).** Attaching or detaching one container loses no data and is
trivially reversible, so — like start/stop — it acts on click with no confirmation. The guarded
decision remains removing the whole network, which severs every attachment at once; a single
deliberate connect/disconnect is not that.

**Attachment is read, never assumed.** The management dialog derives both lists from the
*containers* — a container reports the networks it is on — so "attached" and "connectable" are
the engine's truth, re-read after every change rather than patched. That also sidesteps a stale
trap: the network summary's attachment list is names, while connect/disconnect need ids, and the
container list carries both.

**The shape.** Two channels (`networks:connect`, `networks:disconnect`), each a strict
`{networkId, containerId}` validated at the boundary; two service methods over
`getNetwork(id).connect/disconnect({Container})`; the preload methods and handlers; and a
`Waypoints` action on each network row (disabled for `host`/`none`, where the engine has no such
operation) opening a dialog that lists attached containers with a disconnect each and a picker to
connect another. i18n `networks.connections.*` plus `common.close`, en + de.

**Verified:** 508 tests (7 new — connect, disconnect, and a failure at the service; accept and
three rejections across both IPC schemas), typecheck, lint, build all clean. No new dependency;
no guard involvement (reversible).

**Next up**

1. **A DOM test setup** (happy-dom + testing-library) — the renderer now has four dialogs, an
   inline rename, and this picker, all tested only at their service/IPC edges. This is the
   clearest remaining coverage gap; still an owner-review call (new dev dependencies + vitest
   config), logged rather than taken.
2. **Reflect a rename in the panel header** — small, still open from iteration 25.
3. **Image tag / history** — the remaining §1 image verbs with no implementation.

---

## Iteration 27 — create a network (2026-07-22)

**Why this:** the symmetric half of the last pass. Volumes could be created; networks still
could not, though §1 lists it. With the `volumes:create` channel as a template the wiring was
familiar, so the pass could spend its attention on the two ways networks differ.

**The two differences, handled.**

1. **The create call returns only an id.** `createNetwork` does not hand back the network the
   way `createVolume` hands back the volume, so the service inspects the new network once and
   maps *that* through the same `mapNetwork` the list uses — a created network is indistinguishable
   from a listed one, attachments and all (none yet).
2. **A network has a meaningful option worth surfacing.** Rather than a name-only form, the
   dialog offers the one toggle that needs no extra configuration and changes real behaviour:
   **internal** — no outbound route, so attached containers reach each other and nothing else.
   The driver is left at the engine's `bridge` default; the drivers that would need a parent
   interface (macvlan, ipvlan) are deliberately not offered as a field that could only fail.

The rest mirrors iteration 26: a `NetworkCreateRequest` and `NETWORK_NAME_PATTERN` in shared, a
strict `networks:create` schema (name grammar plus a required `internal` boolean, and a driver
key is refused), the preload method and handler, and a "Create network" dialog validated live.
Non-destructive, so no DangerGuard.

**Verified:** 501 tests (4 new — service create asserts the inspect-and-map and the exact
create options, plus a conflict; IPC accept + reject), typecheck, lint, build all clean. No new
dependency.

**Next up**

1. **Connect / disconnect a container from a network** — the remaining §1 network verb, and the
   first that is neither pure-create nor guarded-remove: it needs a container picker.
2. **A DOM test setup** (happy-dom + testing-library) — three stateful dialogs now (pull, volume,
   network) plus two rename/edit flows, all tested only at their service/IPC edges. This is
   becoming the highest-leverage untested seam; still an owner-review call (iterations 22–26).
3. **Reflect a rename in the panel header** — small, still open from iteration 25.

---

## Iteration 26 — create a volume (2026-07-22)

**Why this:** surveying the services against §1's target scope, volumes and networks both
listed **create** and had neither — every domain could list, remove and prune, but nothing
could bring a resource into being except the stack wizard. Volume create is the cleanest of
the two (a name, and the engine defaults the rest) and, like rename, non-destructive — it adds
storage, so no DangerGuard.

**A new IPC channel, end to end.** Unlike the last few passes this needed a whole channel, so
it exercised the full path §3/§8 lay out:

- **Shared** — `VolumeCreateRequest` and a `VOLUME_NAME_PATTERN` beside the volume types; a
  `volumes:create` entry in the channel enum and the response-type map; the `create` method on
  the preload API surface.
- **IPC schema** — `volumes:create` validates the name against that pattern, length-bounded and
  strict (an unknown key like a smuggled `driver` is refused), so nothing unvalidated reaches
  the service (§8).
- **Service** — `create(handle, {name})` calls `client.createVolume` and maps the result back
  through the same `mapVolume` the list uses, so a fresh volume shows up identical to a listed
  one (no usage, unknown size). An engine conflict returns a typed error.
- **Preload + handler** — the method is whitelisted in the bridge and the handler wires it to
  the service, both one line, matching the list/remove entries around them.
- **View** — a "Create volume" button in the page toolbar opens a small dialog (mirroring the
  image pull dialog): one name field, validated live against the shared pattern to gate the
  submit, an inline error on failure, and on success it closes and reloads — the engine's
  `create` event would refresh the list anyway, but the explicit reload makes it immediate.
- **i18n** — a `volumes.create.*` group in en and de (parity green).

**Verified:** 497 tests (4 new — service create + conflict, IPC accept + reject), typecheck,
lint, build all clean. The "every channel has a schema" contract test now also guards the new
channel. No new dependency; non-destructive, so no guard involvement.

**Next up**

1. **Create a network** — the symmetric §1 gap, a little larger (driver, and optionally a
   subnet/internal toggle). The volume channel here is the template.
2. **A DOM test setup** (happy-dom + testing-library) — the create and rename dialogs are
   stateful and tested only at their service/IPC edges. Owner-review call (iterations 22–25).
3. **Reflect a rename in the panel header** — small, still open from iteration 25.

---

## Iteration 25 — rename a container (2026-07-22)

**Why this:** first, the standing item — a focus-order audit — was done and came back clean:
focus is globally visible in the accent (`:focus-visible`), `prefers-reduced-motion` is
honoured with a global transition/animation cap, DOM order matches visual order in every row,
and the only two `tabIndex` uses are correct (a scrollable log region at 0, a programmatic
target at -1). The hover-reveal copy controls added over the last three iterations are keyboard-
reachable and reveal on focus. Nothing to fix — recorded so it is not re-audited from scratch.

So this pass took the next real capability gap. §1 lists container **rename**, and it was the
one lifecycle verb with no implementation. It is also the easy kind: renaming loses no data, so
it is frictionless by design (§7) — no DangerGuard, no confirm.

**Built end to end.**

- **Shared** — a `rename` variant on `ContainerAction` carrying the new name, and a single
  `CONTAINER_NAME_PATTERN` (the daemon's own grammar) exported beside it.
- **IPC** — the `containers:act` schema gains a `rename` case whose name is length-bounded and
  matched against that pattern, so a bad name is refused at the boundary (§8), never reaching
  the engine. Six malformed names and a missing name are proven rejected.
- **Service** — one `case 'rename'` calling `container.rename({ name })`, returning the same
  typed `Result` as the other actions; an engine conflict (name in use) comes back as an error,
  not a throw.
- **View** — an inline rename in the detail panel's identity section: a pencil opens a field
  seeded with the current name, Enter or the check applies, Escape or the cross abandons. The
  name is validated live against the shared pattern to gate the confirm and show a hint, and
  Escape while editing cancels the edit without also closing the panel. On success the panel
  updates in place and the list refreshes off the `rename` engine event it already listens for.
- **i18n** — `panel.fields.name`, `panel.rename`, `panel.invalidName`, and reusable
  `common.confirm`/`common.cancel`, in en and de (parity green).

**Verified:** 493 tests (4 new — service success + conflict, IPC accept + reject), typecheck,
lint, build all clean. No new dependency. Non-destructive, so it correctly does *not* touch the
DangerGuard.

**Next up**

1. **Reflect the rename in the panel header** — the identity row updates on success, but the
   panel's title still shows the name it was opened with until reopened. A small refresh.
2. **A DOM test setup** (happy-dom + testing-library) — the rename field is the most stateful
   renderer piece yet tested only at its service/IPC edges; a DOM harness would cover the edit
   interaction directly. Owner-review call (iterations 22–24).
3. **Copy in the compose view** — services there still show names/ids with no copy.

---

## Iteration 24 — copy reaches the last two lists (2026-07-22)

**Why this:** finishing the copy arc. Containers (panel), then images (row) could copy their
identifier; volumes and networks still could not. Leaving two of four lists out is the same
half-finished feeling that iterations 20→21 fixed for ports.

**What changed.** The same hover-revealed `CopyButton` now sits beside the volume name and the
network name — transparent until the row is hovered or the control is tabbed to, reserving its
space so nothing shifts. The copy value is the *full* name in both cases, which matters most
for the truncated ones: an anonymous volume shows twelve of its sixty-four hex characters, and
a compose-generated network name is often clipped to fit. One shared string, `common.copyName`,
labels both — "Copy name" reads correctly in either row, so it did not need a per-resource key.

**A small consistency note.** Where an identifier is a name people type (volumes, networks) the
copy value is the name; where it is a digest people paste (images) it is the full sha256; and
the container panel copies the long id behind its short form. In every case the visible text is
the readable short form and the copy is the complete value — the rule is "copy what you cannot
retype", applied per resource.

**Verified:** 489 tests, typecheck, lint, build all clean. Reuses the tested clipboard core, so
the change is wiring plus one shared string (en + de, parity green). Renderer-only; no engine,
guard or dependency changes.

**Next up**

1. **Focus order through a page** — now overdue: three of the four lists gained a focusable
   mid-row control, so whether Tab moves through a row and its actions in a sensible order is
   worth actually measuring (from iteration 15).
2. **A DOM test setup** (happy-dom + testing-library) — the copy hooks/components and the
   hover-reveal are now used in four places but tested only at the pure core; a DOM harness
   would let the components themselves be tested. Owner-review call (iterations 22, 23).
3. **Copy in the compose view** — services there show container names/ids with no copy yet.

---

## Iteration 23 — the image id copies, on hover (2026-07-22)

**Why this:** iteration 22 added copy to the container detail panel, but images have no detail
panel — their id lives in a list column, and the full `sha256:` digest (the thing you actually
paste to pin an image) was nowhere. The natural next surface, with a wrinkle: a list is not a
panel.

**The density problem, and the fix.** Dropping an always-visible copy icon onto every image
row would have put a column of little buttons down the list — exactly the noise §9's compact
lists are meant to avoid. So the copy control is revealed on interaction: transparent by
default, it appears when the row is hovered or when it is tabbed to (`focus-within`), so the
keyboard path is not lost with the hover. It reserves its space whether shown or not
(`opacity`, not `display`), so revealing it never shifts the row — the no-layout-shift rule
holds on hover too. The short id stays the visible text; the full digest is the copy value.

**Verified:** 489 tests, typecheck, lint, build all clean — the reveal reuses the
`writeToClipboard` core proved in iteration 22, so the change is wiring plus one new string
(`common.copyImageId`, en + de, parity green). Renderer-only; no engine, guard or dependency
changes.

**Next up**

1. **The same on volumes and networks** — a volume's mountpoint and a network id are the
   remaining identifiers with no copy; the hover-reveal pattern here drops straight in.
2. **Focus order through a page** — still unmeasured (from iteration 15). The hover-reveal
   just added a focusable control mid-row, so it is a fair thing to check next.
3. **A DOM test setup** (happy-dom + testing-library) — still an owner-review call (iteration 22).

---

## Iteration 22 — you can copy an id now (2026-07-22)

**Why this:** the last clear gap on the list. The detail panel showed a container's full id
only inside a `title` tooltip — you could see it on hover but not select it, and the image
reference was plain text too. Copying an id, digest or reference is a constant docker chore,
and there was no way to do it in the app.

**What changed.** A reusable `CopyButton` sits beside the full container id and the image
reference in the detail panel. It copies the value, then flashes a check for a moment before
resetting. It is deliberately quiet (§9): muted until hovered, since it repeats down the panel
and must not compete with the text it serves; the accent — not a status colour — marks the
acknowledgement, because a copy is an action, not a state. The button's accessible label names
*what* it copies ("Copy container ID"), never the value, which may be a secret-looking string
(§8).

**Kept honest against the node-only test setup.** The clipboard call and the "copied" flash
would need a DOM to test as a hook, so the part with real branches — `writeToClipboard` — is a
pure function taking the clipboard as a parameter: it refuses empty text, turns a denied or
absent clipboard into a `false` a click handler can ignore, and never throws. Four tests cover
those branches; the React flash on top is left to the hook, as the panel's other view details
are. No DOM test dependency was added — that call stays for owner review.

**Verified:** 489 tests (4 new), typecheck, lint, build all clean. New `common.copy/copied/copyId/copyImage`
strings in en and de (locale parity green). Renderer-only; no engine, IPC, guard or dependency
changes.

**Next up**

1. **Copy the same way elsewhere** — image digests on the images page, a volume's mountpoint,
   a network id. `CopyButton` is ready; each is a one-line drop-in.
2. **Focus order through a page** — still unmeasured (from iteration 15).
3. **A DOM test setup** (happy-dom + testing-library) would let the hooks and components be
   tested directly; it adds dev dependencies and touches the vitest config, so it is an
   owner-review call, logged here rather than taken.

---

## Iteration 21 — the detail panel opens ports too (2026-07-22)

**Why this:** iteration 20 made a published port a link in the list row, but the container
detail panel still rendered the same ports as plain chips. A feature that works in one place
and not the obvious next one reads as unfinished — and the pure `portOpenUrl` was already
sitting there ready to reuse.

**What changed.** The panel's identity-section ports now use a `PortTag` that opens a
published http port in the browser, exactly like the row: the accent chip gains the
external-link glyph and the same accessible "open {{address}}" label, and non-openable ports
(internal, udp/sctp) stay plain text. The panel reads the engine transport straight from the
connection store rather than taking a new prop — it already fetches its own detail, so it owns
its own dependencies — and resolves the URL with the same §7-aware `portOpenUrl`. The open path
is the §8 `window.open` handler again; still no new IPC.

**No new tests, and that is the point.** The reachability logic was pinned down in iteration
20; this pass only reuses it on a second surface, so the honest change is UI wiring. Test count
holds at 485, all green, and the two port surfaces now behave identically.

**Verified:** typecheck, lint, 485 tests, build all clean. Renderer-only; no engine, guard,
dependency or string changes (the `containers.openPort` label was already added last iteration).

**Next up**

1. **Copy-to-clipboard for IDs, digests and mountpoints** — the remaining clear gap; the panel
   shows a full id only in a tooltip. Weigh the small hook against the node-only test setup.
2. **Focus order through a page** — still unmeasured (from iteration 15).
3. **A published port in the compose view** — only once that view lists ports; today it does
   not, so there is nothing to link yet.

---

## Iteration 20 — a published port is a link to it now (2026-07-22)

**Why this:** the first genuinely new capability after three tidy-up passes, and the clearest
one the container list was missing. A published port is the whole reason many containers exist
— a web app on `8080`, an admin UI on `15672` — and the list showed the number but made you
read it, switch to a browser, and type `localhost:8080` yourself. The port chip should just be
the link.

**What changed.** A published, http-capable port in a container row is now a button that opens
the service in the system browser. The renderer calls `window.open`, which the main process
already intercepts and hands to `shell.openExternal` for http(s) only (§8) — so this needed no
new IPC and the window never navigates itself. The chip keeps its accent, gains an
external-link glyph, and carries an accessible label naming the address it opens.

**The address is resolved, not assumed (§7).** A published port lives on whichever machine runs
the engine, so the URL is built from the active transport: `localhost` for the local socket,
the remote host for a tcp connection. A container's own bind address is honoured only when the
engine is local — a remote engine's `127.0.0.1` is the remote box's loopback, not ours — and a
wildcard bind (`0.0.0.0`, `::`) collapses to the engine host. Only tcp ports become links; a
udp/sctp or internal-only port stays plain text, since there is nothing a browser can open.
This all lives in a pure `portOpenUrl(port, transport)` with nine tests, so the reachability
rule is verified rather than eyeballed.

**Verified:** 485 tests (9 new), typecheck, lint, build all clean. New string `containers.openPort`
added in en and de (locale-parity test stays green). No engine, guard or dependency changes; the
open path reuses the existing §8 window-open handler.

**Next up**

1. **The same link in the detail panel and the compose view** — the ports section there still
   renders plain chips; `portOpenUrl` is ready to drop in.
2. **Copy-to-clipboard for IDs, digests and mountpoints** — still the other clear gap; weigh the
   small hook against the node-only test setup.
3. **Focus order through a page** — still unmeasured (from iteration 15).

---

## Iteration 19 — one hook holds the sort state every list was copying (2026-07-22)

**Why this:** the top item left by iteration 18. With the comparators extracted, all four
list pages still held the *same* three lines — `useState` for the key, `useState` for the
direction, and a byte-identical `toggleSort` — differing only in the initial column. That is
state logic living in a component, copied four times (§10).

**What changed.** `hooks/useTableSort.ts` now owns it: `useTableSort(DEFAULT_ASCENDING, initialKey)`
returns `{ sortKey, ascending, toggle }`. The click rule — same column flips direction, a new
column jumps to its own default — is a pure `nextSort(current, key, defaults)` beside it, so
the behaviour is tested once (three cases) instead of trusted in four pages. Each page dropped
its two `useState`s and its `toggleSort` for a single call, and the initial direction is now
read from the list's `DEFAULT_ASCENDING` rather than a literal that had to be kept in step by
hand.

**One TypeScript sharp edge worth recording.** The first cut inferred the generic `K` from the
`initialKey` argument, so `useTableSort(DEFAULT_ASCENDING, 'state')` narrowed the whole hook to
the single key `'state'` and every other `toggleSort('name')` failed to compile. The fix is
`NoInfer`: `initialKey: NoInfer<K>` (and the same on `nextSort`'s `current`/`key`) makes `K`
infer *only* from the `DEFAULT_ASCENDING` record, so it is the full `SortKey` union. Reach for
`NoInfer` when one argument should define a generic and the others should merely be checked
against it.

**Verified:** 476 tests (3 new), typecheck, lint, build all clean. Renderer-only; no engine,
IPC, guard, dependency or string changes. The four lists sort exactly as before — this only
removes the duplication behind them.

**Next up**

1. **Copy-to-clipboard for IDs, digests and mountpoints** — still the clearest user-facing gap
   (from iteration 18); weigh the small `CopyButton`/hook against the node-only test setup.
2. **Open a published port** via `shell.openExternal` from the main side — a full end-to-end
   feature (service/IPC/view/i18n/tests).
3. **Focus order through a page** — still unmeasured (from iteration 15).

---

## Iteration 18 — the other three lists sort like the first one now (2026-07-22)

**Why this:** iteration 17 pulled the container sort into a pure, tested `sort.ts`, but the
images, volumes and networks pages still each carried their own inline `switch` — the same
business-logic-in-a-component §10 warns off, tripled, and untested. Reading across the four
pages to "optimize based on what's there" (the owner's ask) put the fix in plain sight, and
it turned out to be more than a tidy: two of the three had ordering bugs.

**What changed.** Each page's sort now lives in a pure `features/<area>/sort.ts` —
`sortImages`, `sortVolumes`, `sortNetworks`, each with its `SortKey` union and a
`DEFAULT_ASCENDING` map — mirroring the container module. The pages keep only the sort
*state*; the initial `ascending` is now read from `DEFAULT_ASCENDING` instead of a second
hand-written literal that had to agree with `toggleSort`. `primaryName` (an image's display
name) moved into the images module beside the only code that uses it.

**Two ordering bugs the extraction surfaced.**

1. **Images and volumes had no tiebreak on size or created.** Two equally-sized images (or
   volumes) had an order the engine happened to return, and volume sizes arrive *live* — so
   a refresh could swap two equal rows for no visible reason, the exact jitter §9 forbids.
   All columns now break ties by name.
2. **The network `driver` column flipped its tiebreak with the sort direction.** The name
   tiebreak sat inside the `* direction`, so sorting drivers descending also reversed the
   names within each driver. Ties now break by name A→Z regardless of direction, matching
   the other three lists — a run of `bridge` networks reads the same way whichever way the
   arrow points.

**Verified:** 473 tests (8 new, covering all three sorts + the stability property),
typecheck, lint, build all clean. Renderer-only; no engine, IPC, guard or dependency
changes, and no new user-facing strings.

**Next up**

1. **A shared `useTableSort`** — the four pages now hold an identical `toggleSort` and
   `sortKey/ascending` pair. One hook parameterised by `DEFAULT_ASCENDING` would remove the
   last of the duplication; each page would keep only its comparator.
2. **Copy-to-clipboard for IDs and digests** — there is no way to copy a container id, image
   digest or mountpoint; they can only be read from a tooltip. A small `CopyButton` in the
   detail panels would be a genuine, everyday convenience (needs a hook, so weigh it against
   the node-only test setup).
3. **Open a published port** — a container's published port could open `http://localhost:<port>`
   via `shell.openExternal` from the main side. Useful, but a full end-to-end feature.
4. **Focus order through a page** — still unmeasured (from iteration 15).

---

## Iteration 17 — the load column sorts, without the list ever twitching (2026-07-22)

**Why this:** the standing top item — the CPU/memory column was the one thing in the
container list you could read but not order by, while name, status and created all sorted.
An operator scanning a busy engine wants "show me the hot ones", and the column that answers
that was inert.

**What changed.** The container sort was inline in `ContainersPage` — a `switch` over three
keys with no test around it, exactly the business-logic-in-a-component §10 warns off. It now
lives in `features/containers/sort.ts` as a pure `sortContainers(items, ctx)` plus the
`SortKey` union and a `DEFAULT_ASCENDING` map, and the page holds only the sort *state*. That
made the fourth key — `load` — a small addition with real coverage: eight fixture cases for
the four columns, direction, tie-breaking and the not-yet-reported case.

**Two things the live values forced.**

1. **A container without a sample never leads the list.** Load only exists while a container
   runs, so a stopped one has no reading. Rather than treat "no sample" as zero (which would
   float every idle container to the top the moment you sort descending), unsampled rows sink
   to the bottom whichever way the arrow points. You sort by load to find load; rows with none
   get out of the way.
2. **The list must not twitch.** Samples arrive about once a second, and the page already
   re-renders on each. Two guards keep §9's "no layout shift": ties always break by name A→Z
   independent of direction, so equal-load rows hold a fixed order instead of swapping; and the
   sort only reads samples when the `load` column is active (a stable empty map otherwise), so
   the other three orders don't re-run once a second under values they never consult. The
   header defaults `load` to highest-first, since that is the question the column is asked.

**Verified:** 465 tests (8 new), typecheck, lint, build all clean. No new deps; the `load`
column label already existed in en/de, so nothing new to translate. No engine or guard code
touched — this is renderer-only ordering.

**Next up**

1. **Focus order through a page** — iteration 15 covered composite widgets; whether Tab
   reaches everything on a page in a sensible order is still unmeasured.
2. **Sort the other lists by their live column** — images by size, volumes by mountpoint use;
   the extracted-pure-sort pattern here is the template.
3. **Wizard create path against a real engine** — still unexercised; needs consent.

---

## Iteration 16 — the shell, the wizard, and one page that lied (2026-07-21)

**The ask.** The owner said the sidebar, the section headers and the wizard "look slapped
together", the search box was too small, the window still wore the desktop's own title bar,
and the wizard's structure was unclear. All true. This was one overhaul, committed in four
parts.

**Window chrome.** The window is frameless and draws its own bar: a "DockNox" wordmark
instead of an icon, a drag region across the whole bar, and three controls where close is
the only one that turns red. Window commands go through IPC and act only on
`BrowserWindow.fromWebContents(event.sender)` — a renderer can move its own window and
nothing else.

**Sidebar.** The mark is centred with room around it; navigation is split into *workloads*,
*resources* and *engine* with labelled groups, because six identical rows say nothing about
what is different between a container and a network. Rows gained hover states and an accent
edge when active. Creating a stack sits above the list, apart from navigation, since it is
not navigation.

**Page headers.** One `PageHeader` for all six pages: title, count and the page's own
resource icon on the first row; filters, search and actions on the second. The search box is
now a search box rather than a slot. The header folds its second row away when a page has
neither filters nor search, so System no longer spends a row on one button. Lists start on
the same vertical line as the heading above them.

**Wizard.** The three regions were all on screen with nothing to say which came first, so
the stack name had drifted into the title bar and the templates — the fastest way to a
working stack — were a horizontally scrolling strip on the bottom edge. Now: numbered steps
(*pick blocks*, *assemble*, *review and build*); the name field at the head of the canvas
where it shows what it will name; templates as a described grid in the empty canvas, hidden
once services exist because applying one replaces them; and a review row that states the
plan as figures — containers, network, volumes.

**Two real bugs found by driving it rather than reading it.**

1. Opening the wizard focused the Close button, because `showModal()` focuses the first
   tabbable element. Open the wizard, press Enter, wizard gone. Focus now starts on the name
   field.
2. On a Compose project, "down" and "down with volumes" were the same red text link. Only
   one of them deletes data. The data-losing one now carries a destructive outline, a trash
   icon and the count of volumes it would take (§7, §9).

**Verified:** 457 tests, typecheck, lint, build clean at every commit. The built app was
driven through all six pages and the wizard (template applied, plan reviewed — never built)
in both themes, with light-theme colours confirmed by sampling pixels rather than by eye.

---

## Iteration 15 — composite widgets keep their keyboard promise (2026-07-21)

**Why this:** the other half of §9's quality floor. Contrast was measurable; so is this.
The audit found **five ARIA composite widgets and not one of them implemented the keyboard
behaviour its role announces** — no arrow-key navigation anywhere, and none of the three
tab lists referenced a `tabpanel`. A screen reader says "tab list, 4 items", the user
presses an arrow, and nothing happens. That is worse than plain buttons, because it
describes an interface that does not exist.

**Two different defects, not one**

- **Wrong role.** The resource-page filter groups were `role="tablist"`, but they filter a
  table rather than switching panels — there is no tabpanel for them to control. They are
  now a `role="group"` of `aria-pressed` toggle buttons, which is what they actually are.
  Fixing the role removes the obligation rather than implementing a pattern that never fit.
- **Missing behaviour.** The panel tabs, the wizard's source tabs and the two settings
  radio groups are genuine composite widgets. They now share `useRovingFocus`: one Tab
  stop, arrows in both axes, Home and End, and each tab points at the region it controls.

**The verification changed the design.** My first implementation had selection follow
focus, which is the usual default. Driving it in the built app showed focus being dropped
after the first arrow: switching view unmounts the whole panel, tab strip included, so the
button being arrowed from ceases to exist. Worse, the same behaviour meant **arrowing
across the terminal tab would start a shell inside the container**. Tabs now use manual
activation — arrows move focus, Enter or Space commits, which a button does natively — and
radio groups keep automatic activation, where nothing unmounts and switching is free.

**Verified:** 457 tests (5 new), typecheck, lint, build clean. Driven in the built app:
one tab stop, arrow moves focus while selection stays put, End reaches the terminal tab
without starting anything, ArrowRight from the last wraps to the first, and the filter
groups report `role="group"` with `aria-pressed` and zero leftover tab roles.

**Next up**

1. **Sort by load** — the CPU column still cannot be sorted while its neighbours can.
2. **Focus order through a page** — this covered composite widgets; whether Tab reaches
   everything in a sensible order is still unmeasured.
3. **Wizard create path against a real engine** — still unexercised; needs consent.

## Iteration 14 — the light theme was not actually legible (2026-07-21)

**Why this:** §9 sets a quality floor — "meets WCAG AA contrast in both themes" — that I had
never measured, only eyeballed. Applying that lens found the worst defect this loop has
produced, and I produced it myself in iteration 4.

**What was wrong.** The light theme overrode surfaces, text and accent but never the status
colours, so light mode rendered colours tuned for a near-black background:

| colour on light surface | measured | required |
|---|---|---|
| status-paused (amber) | **2.02:1** | 4.5:1 |
| status-running (emerald) | **2.39:1** | 4.5:1 |
| status-error (red) | **3.54:1** | 4.5:1 |

Status is the one thing docknox renders in colour at all, and §9 requires it be readable as
icon *plus colour plus text*. Washed-out text defeats the whole convention. When I shipped
the light theme I looked at a screenshot and called it "genuinely good"; a screenshot cannot
measure a ratio.

**Changed**

- Light-mode status colours restated as darkened versions of the same hues — emerald
  `#047857`, amber `#92400e`, red `#b91c1c` — each passing on all three light surfaces.
- A contrast test that parses `tokens.css` and asserts every foreground against every
  surface in both themes. It immediately found **two further failures I had not thought to
  check**, both in dark mode: accent at 4.24:1 and status-error at 4.14:1 on
  `surface-overlay`. The second is the red text inside the destructive confirmation dialog,
  which is the most safety-critical text in the application.
- Those two are fixed by the smallest nudge that passes: accent `#3b82f6` → `#4e90f7`,
  error `#ef4444` → `#f15a5a`.

**A deviation worth the owner's attention.** §9's palette table names `#3B82F6` and
`#EF4444` exactly, and those values *cannot* satisfy §9's own AA requirement on the overlay
surface. I resolved the conflict in favour of legibility and kept the change as small as
possible — side by side the difference is hard to see. If the exact brand hexes matter more,
the alternative is to keep them and stop putting accent or error text on `--surface-overlay`,
which is a two-place change.

**Verified:** 452 tests (15 new), typecheck, lint, build clean. Rendered light mode and read
the computed custom properties back from the document: `#047857`, `#92400e`, `#b91c1c`
applied, with status pills legible against their tints.

**Next up**

1. **Sort by load** — the CPU column exists; sorting by it is a small follow-on.
2. **Focus-visible audit** — contrast was one half of §9's quality floor; keyboard
   navigation and focus order are the other half, and equally unmeasured.
3. **Wizard create path against a real engine** — still unexercised; needs consent.

## Iteration 13 — the global sweep, and a correction (2026-07-21)

**Why this:** `system.prune` had been declared among the danger kinds since the beginning
and never implemented. Leaving a promise the code does not keep is worse than either
building it or deleting it, and §1 asks for it, so it got built.

**Checked the alternative first.** Build cache is the other thing the System page reports
without any way to act on it — but this engine has zero cache records, so there was nothing
to verify a build-cache prune against. Unverifiable work is not the highest-impact work.

**Changed**

- `proposeSystemPrune`, **composed from the same eligibility predicates the per-resource
  prunes use**. `isPrunableContainer`, `isDanglingImage` and `isPrunableNetwork` are now
  exported and used in both places, because a container too risky to sweep from the
  Containers page must be equally untouchable from the System page — and that only stays
  true with one definition of each rule.
- **Volumes are never included**, matching `docker system prune`. They are the one resource
  whose removal cannot be undone, so reclaiming that space stays a deliberate act on its
  own page.
- **No cascading.** Removing stopped containers frees further images and networks, but the
  plan removes exactly what it listed. A sweep that grows between the confirmation and the
  execution is what §7 forbids; running it twice is the honest way to reach a fixed point.
- Containers are removed before networks and images, since neither can go while something
  references them. That ordering is asserted, not assumed.

**Verified:** 437 tests (11 new), typecheck, lint, build clean. Against the live engine,
plan only: 8 stopped containers, 1 dangling image, 0 networks — with zero running or paused
containers, zero tagged images and zero protected networks included. Left unconfirmed, so
nothing was removed.

**A correction I owe the owner.** That single dangling image is my doing. In iteration 1 I
pulled `mariadb:11.8` to exercise the pull path and reported that nothing was downloaded
because the image was already present. The registry had a newer digest for that tag, so the
pull fetched ~466 MB, moved the tag, and orphaned the previous image at 455 MB. I described
what I expected the command to do instead of checking what it did — the same mistake as the
exec assumption in iteration 10, in a report rather than in code. Iteration 1's entry has
been corrected in place. The image is the owner's to remove; the sweep built here would
take exactly it, but nothing has been removed without their say-so.

**Next up**

1. **Sort by load** — the CPU column exists; sorting by it is a small follow-on.
2. **Build cache prune** — worth revisiting on an engine that actually has cache records.
3. **Wizard create path against a real engine** — still unexercised; needs consent.

## Iteration 12 — prune stopped containers (2026-07-21)

**Why this:** images, volumes and networks all have a prune button; containers did not, so
clearing out a development machine meant removing stopped containers one at a time. The
page already counted them for its "Stopped" filter tab — the number was on screen with no
action attached to it.

**Changed**

- `proposePrune` on the container service, enumerating every stopped container by name.
- **`paused` and `restarting` are deliberately not eligible.** Both still hold a live
  process, and sweeping them as "not running" would kill work nobody offered up. Only
  `created`, `exited` and `dead` qualify. This is the kind of definition that looks like a
  detail until it deletes something.
- Removal is unforced and never takes volumes: a container that started again between the
  plan and the confirmation fails loudly rather than being torn out, and a sweep is not
  permission to delete anyone's data. The confirmation says plainly that named volumes are
  kept but the container's own writable layer is not.
- New `container.prune` danger kind so the dialog is titled "Remove stopped containers?"
  rather than borrowing the single-container wording.

**Verified:** 426 tests (6 new), typecheck, lint, build clean. Against the live engine,
read-only: 8 exited and 1 running container, a plan with exactly 8 targets, `destroysData`
false, and **zero running or paused containers included** — the property that matters most,
checked against real data rather than assumed. The plan was left unconfirmed, so nothing on
the machine was touched.

**Next up**

1. **Sort by load** — the CPU column exists; sorting by it is a small follow-on.
2. **System prune** — `system.prune` is still declared among the danger kinds and never
   implemented. With per-resource prunes now complete for all four resources, the honest
   options are a composed global sweep or deleting the dead kind.
3. **Wizard create path against a real engine** — still unexercised; needs consent.

## Iteration 11 — CPU and memory in the container list (2026-07-21)

**Why this:** "which container is eating my machine" is the question people open a Docker
GUI to answer, and until now it took opening each container's panel one at a time.

**Checked the cheap option first.** One-shot stats (`stream: false`) would have avoided
holding connections, and — unlike the naive exec fallback last iteration — the premise
*did* hold: a single sample carries a precpu baseline, so CPU comes out correct. But each
call takes **1–1.5 s**, because the engine samples twice internally. Polling N containers
that way is no cheaper than streaming them and adds connection churn, so the existing
shared-stream infrastructure won.

**Changed**

- `container-stats` store holding one subscription per *running* container. Stopped
  containers are never subscribed: they report nothing, and a stream that sits silent
  forever is pure cost.
- The set is **reconciled**, not rebuilt. A re-render with the same containers leaves
  every stream alone; only genuine arrivals and departures open or close anything. Live
  handles live outside the store, because putting them in it would make each arriving
  sample a reason to re-render everything holding one.
- A pending marker guards the gap between asking for a subscription and receiving it, so a
  second reconcile in the same tick cannot open two streams for one container, and a
  container that stops mid-open has its stream disposed on arrival.
- The row shows CPU over memory in tabular figures, sized for its widest reading, so a
  changing number never shifts the column beside it (§9).

**Verified:** 420 tests (7 new on the reconciliation, which is where the invisible bugs
live), typecheck, lint, build clean. Driven in the built app with emulated engine streams:
rows show 42.5 % and 0.4 % live, the stopped container shows an em dash, exactly **two**
streams are open for two running containers, and **zero** remain after leaving the page —
the no-orphaned-streams rule (§6) demonstrated rather than asserted.

**Next up**

1. **System prune** — `system.prune` is declared among the danger kinds and never
   implemented; either build it or drop the dead kind.
2. **Sort by load** — the column exists now, so sorting by CPU is a small follow-on.
3. **Wizard create path against a real engine** — still unexercised; needs consent.

## Iteration 10 — the terminal picks a shell that exists (2026-07-21)

**Why this:** the terminal made the operator guess. Pick `/bin/bash`, and on an Alpine image
you get the engine's "no such file or directory" and a hint to try another. The app knows
the candidates; it should try them.

**The interesting part: my first implementation was wrong, and the tests agreed with it.**

The obvious design is to start the session and catch the failure. I built that, wrote six
unit tests against a fake that threw for a missing shell, and all of them passed. Then I
checked the premise against a live engine:

```
ASSUMPTION BROKEN: starting a missing binary resolved
fallback: tried [/bin/docknox-definitely-absent] -> connected via /bin/docknox-definitely-absent
```

The engine *accepts* the start of an exec whose binary is missing and reports the failure
afterwards. Shipped, auto mode would have handed back a dead terminal that looked
connected — strictly worse than the error it replaced. The tests passed because the fake
encoded my belief rather than the engine's behaviour, which is the failure mode of any test
written from an assumption instead of an observation.

**What the engine actually does**, established by probing it: a missing shell leaves
`Running: false, ExitCode: 127`, and a non-interactive probe (`[shell, '-c', 'exit 0']`)
returns 127 for absent, 0 for present. Deterministic, no race.

**Changed**

- `selectShell` probes each candidate with a throwaway non-interactive exec and takes the
  first that exits 0. One fast round trip per candidate buys a definite answer instead of a
  race against a session that may or may not have died yet. 126 — found but not executable —
  counts as a no, as does an unreadable exit code.
- The exec request now carries `shells`, a candidate list, rather than an argv command. That
  is also a narrower surface: the renderer opens terminals, it does not name arbitrary
  commands to run.
- An `exec-ready` frame reports which shell won, so the header says `Connected · /bin/bash`
  rather than repeating what the user asked for.
- The picker defaults to Auto (bash → sh → ash) and keeps explicit choices. When nothing is
  available, the message says so plainly instead of suggesting another guess.

**Verified:** 413 tests (9 rewritten around the real signal), typecheck, lint, build clean.
Against the live engine: auto resolves to `/bin/bash` in the Shopware container, a missing
shell placed first is skipped in favour of `/bin/sh`, and a list of only-absent shells is
refused rather than resolving.

**Next up**

1. **Stats in the container list** — a CPU column, now that the plumbing exists.
2. **System prune** — `system.prune` is declared among the danger kinds and never
   implemented; either build it or drop the dead kind.
3. **Wizard create path against a real engine** — still unexercised; needs consent.

## Iteration 9 — Escape stops stealing keypresses it does not own (2026-07-21)

**Why this:** flagged while auditing last iteration, and confirmed by reproducing it before
touching anything. Three panels bound a window-level `keydown`, so Escape closed the panel
regardless of what was in front of it or where focus was.

**Reproduced first.** Opened a container panel, opened the wizard on top, sent one Escape:
the panel behind the modal closed. In real use the dialog would close too, so a single
keypress dismissed two things and only one of them was intended — and the one the user
could not see is the one that quietly went away.

**Changed**

- `useEscapeToClose`, replacing the three copies of the effect. It ignores Escape when a
  `dialog[open]` exists, because a modal makes what is behind it inert and the keypress
  belongs to the dialog; and when focus is inside an input, textarea or select, where
  Escape already means clear-this-field rather than close-the-panel.
- Also honours `defaultPrevented`, so anything that has already handled the key wins.
- The terminal keeps its own stricter rule and does not use the hook: inside a shell,
  Escape belongs to the shell, and `vim` would be unusable otherwise.

**Verified:** 403 tests, typecheck, lint, build clean, plus all three behaviours driven in
the built app — modal in front leaves the panel alone, Escape in the search box leaves the
panel alone, and Escape with nothing in front still closes it. The last case matters as much
as the fixes: it would have been easy to over-correct into a panel that no longer closes.

**Not unit-tested:** the hook is inherently DOM-bound and the suite runs without a DOM
environment. Adding jsdom for one hook is a dependency I would rather the repo owner
choose; the behaviour is covered by the render harness instead.

**Next up**

1. **Exec shell fallback** — try bash, drop to sh, rather than making the user choose after
   a failure.
2. **Stats in the container list** — a CPU column, now that the plumbing exists.
3. **System prune** — `system.prune` is declared in the danger kinds and never implemented;
   either build it or drop the dead kind.
4. **Wizard create path against a real engine** — still unexercised; needs consent.

## Iteration 8 — language preference (2026-07-21)

**Why this:** docknox ships English and German and detects the desktop locale, with no way
to override it. A developer on a German desktop who wants an English technical interface —
or the reverse — had no recourse. The settings surface from iteration 4 existed to host
exactly this.

**Changed**

- `language: 'system' | 'en' | 'de'` alongside the theme, persisted the same way. Updating
  one preference leaves the other alone, which is now covered by a test rather than assumed.
- `system` re-resolves detection on every start rather than freezing whatever was detected
  once, so moving the desktop to another locale is picked up without touching settings.
- Each language is labelled with **its own name** — English, Deutsch — never translated.
  Someone who cannot read the current interface needs to spot theirs in the list, and
  "German" is no help to a reader looking for "Deutsch". Only "System" is translated, since
  whoever reads it can already read the interface.
- Switching also updates the document's `lang` and `dir`, so the RTL plumbing stays correct
  when a right-to-left language is eventually added.

**Verified:** 403 tests (3 new), typecheck, lint, build clean. Drove the built app: it
detected German from the desktop, switching to English re-rendered the whole interface live
(`Neuer Stack` → `New stack`, `Erscheinungsbild` → `Appearance`), switching back restored
German, and the choice persisted as `{ theme: 'dark', language: 'de' }`.

**Noted while auditing, not yet fixed:** three panels bind a window-level `keydown` for
Escape, so pressing Escape with the wizard open closes the panel behind it too. The terminal
already scopes its handler correctly. Worth tightening to focus-scoped handling.

**Next up**

1. **Escape scoping** — panels should close on Escape only when focus is inside them.
2. **Exec shell fallback** — try bash, drop to sh, rather than making the user choose after
   a failure.
3. **Stats in the container list** — a CPU column, now that the plumbing exists.
4. **Wizard create path against a real engine** — still unexercised; needs consent.

## Iteration 7 — the panel knows whether the container is running (2026-07-21)

**Why this:** checking my own recent work rather than reaching for the backlog. The terminal
shipped in iteration 5 was offered on *every* container, including stopped ones — clicking
it produced the engine's "container is not running" after the fact. That is precisely the
dead end I refused to ship two iterations earlier for built-in networks, where the reasoning
was "offering to remove `bridge` and then reporting the engine's refusal is worse than never
offering". Same principle, applied inconsistently by me.

**Changed**

- The terminal tab is unavailable on a container that is not running, with a tooltip saying
  why and what to do. Details and logs stay available, because the engine still holds both
  for a stopped container — only the shell is impossible.
- A session that dies *while open* keeps its tab reachable, so the last output and the exit
  code stay readable instead of vanishing the moment the container stops. That is the case
  a blanket "disable when not running" would have got wrong.
- Extracted `PanelHeader`, since all four panels carried their own copy of title, tabs and
  close button — and since the state rule needs to live in one place rather than four. The
  log panel's clear and jump buttons and the terminal's shell picker pass through an
  `actions` slot. The terminal opts out of auto-focusing the close button: it focuses the
  shell itself, and having focus yanked away the moment a terminal opens is its own bug.

**Verified:** 401 tests, typecheck, lint, build clean. Drove the built app against both a
running and a stopped container: the terminal tab reports `disabled: true` with the
explanatory tooltip for the stopped one and `disabled: false` for the running one.

**Next up**

1. **Language preference** — i18n detects the system language with no override.
2. **Exec shell fallback** — try bash, drop to sh, rather than making the user choose after
   a failure.
3. **Stats in the container list** — a CPU column, now that the plumbing exists.
4. **Wizard create path against a real engine** — still unexercised; needs consent.

## Iteration 6 — shared table and toolbar primitives (2026-07-21)

**Why this:** four pages — Containers, Images, Volumes, Networks — each carried its own copy
of `Th`, `FilterTab` and `SortHeader`, plus the search box, refresh button, prune button and
error banner. Four copies is well past where extraction pays for itself, and the next page
would have made it five. Nothing was broken, so this is priority 3: code quality that makes
future work cheaper and keeps the pages from drifting apart.

**Changed**

- `components/DataTable.tsx` — `Th`, `SortHeader`, and a `DataTable` frame owning the
  `table-fixed` layout, the column widths and the min-width floor that stops columns
  overlapping under a side panel.
- `components/PageToolbar.tsx` — `FilterTabs`, `SearchInput`, `RefreshButton`,
  `PruneButton`, `ToolbarDivider`. The arrangement itself is the thing being shared:
  filters, search, then the destructive sweep held apart from the benign controls.
- `components/ErrorBanner.tsx` — takes a resolved message rather than a `DockerError`, so
  phrasing stays with the caller and this stays presentation.
- All four pages migrated. **1855 lines → 1568**, including the 293 lines of new shared
  components, so roughly 580 lines of duplication removed.

**Method note.** The first attempt stripped the local definitions from three pages with
regex before replacing their usages, which broke the build. I restored from git rather than
patching forward, then rewrote one page in full to prove the API, and only then applied
anchored edits to the rest. Reverting to a known-good state cost less than repairing a
half-migrated file, and the rule about never ending an iteration broken applies mid-flight
too, not just at the end.

**Verified:** 401 tests, typecheck, lint, build clean. A refactor is only safe if behaviour
is unchanged, so all four pages were driven in the built app and probed: row counts, column
headings, filter tabs with their counts, which column reports itself sorted, and the prune
label and disabled state. Each page kept its own defaults — Images, Volumes and Containers
sort by size or status, Networks by name — and its own prune scope wording.

**Next up**

1. **Language preference** — i18n detects the system language with no override; the
   settings surface now exists to host it.
2. **Exec polish** — try bash and fall back to sh, rather than asking after a failure.
3. **Stats in the container list** — a CPU column, now that the plumbing exists.
4. **Wizard create path against a real engine** — still unexercised; needs consent.

## Iteration 5 — interactive exec terminal (2026-07-21)

**Why now:** deferred twice for genuine breakage, but it is the largest capability missing
from the app's own declared scope (§1), and I was not going to keep pushing it back.

**Changed**

- **Transport made bidirectional.** A MessagePort always could carry traffic both ways; the
  preload simply never exposed the sending half. `subscribe` now resolves to
  `{ dispose, send }` instead of a bare function, and the worker accepts input *only* for
  exec sessions — anything posted at a logs or stats port is dropped, so a read-only stream
  stays read-only no matter what the renderer does.
- Exec sessions run with a TTY, which is what makes a shell prompt, an editor draw, and
  Ctrl-C reach the child process. Output passes through untouched: escape sequences are the
  payload, not noise.
- Exec streams are never shared. Logs are per-subscription because a joiner expects its own
  tail; an exec session is per-subscription because it is one person's shell.
- The exit code is read after the stream ends, which is the only point it is available and
  the thing an operator actually wants when a command finishes.
- `ExecPanel` as a fourth tab, with a shell picker (`/bin/sh` first — it exists in every
  image worth execing into). xterm.js reads its colours from the theme tokens, so the
  terminal follows light and dark rather than being the one black rectangle in a light
  interface. React renders the frame and then stays out of xterm's way.
- **Dependency added:** `@xterm/xterm` and `@xterm/addon-fit`, both named in the project's
  own stack (§2), installed with `--ignore-scripts` per §5 and placed in devDependencies
  alongside React — the renderer bundle is built by Vite, so they need not ship in the asar.
  The renderer bundle grows to ~1.3 MB.

**Verified:** 401 tests (14 new), typecheck, lint, build clean. End to end against the live
engine: opened a real shell in the running Shopware container, sent a command, got its
output back, and read exit code 0 after the stream closed. Rendered the panel: four tabs,
shell picker, xterm mounted and fitted.

**The render caught a missing translation** — the Terminal tab was rendering the raw key
`panel.exec`, because the i18n edit had been in a command that was rejected mid-iteration
and I never re-ran that half. Type checking, linting and tests are all blind to this:
i18next renders the key and moves on. So rather than just fixing the instance, this
iteration adds `tests/i18n/locales.test.ts`, which scans every static `t('…')` call in the
renderer and asserts it resolves, and that English and German define identical keys. I
confirmed the guard fails when the key is removed — it names `panel.exec (ExecPanel.tsx)`.

**Next up**

1. **Shared table primitives** — Images, Volumes and Networks each carry their own copy of
   `Th`, `FilterTab` and `SortHeader`. Three copies is where extraction pays for itself.
2. **Language preference** — i18n detects the system language with no override; the
   settings surface exists to host it.
3. **Exec polish** — automatic shell fallback (try bash, drop to sh) rather than asking the
   user to pick after a failure.
4. **Wizard create path against a real engine** — still unexercised; needs consent.

## Iteration 4 — settings service and a reachable light theme (2026-07-21)

**Why this, not exec:** exec needs a dependency install *and* new bidirectional plumbing.
While sizing it I checked the theme system and found something worse than a missing
feature: `index.html` hardcoded `data-theme="dark"` on `<html>`, which permanently
neutralises the stylesheet's `prefers-color-scheme` query. A complete light palette existed
as dead code, and a user whose desktop is in light mode silently got dark anyway. §9
promises both themes; the app delivered neither the choice nor system-following.

**Changed**

- `src/main/services/settings.ts` — the first piece of the persistence layer §4 planned.
  Backed by JSON rather than SQLite: better-sqlite3 is listed as a default *to confirm
  before adding*, and it is a native module needing an ABI rebuild. Adding one unattended
  is not a call to make in a loop, and the interface is narrow enough that swapping the
  backing store later touches one file. Writes go through a temp file and a rename, so a
  crash mid-write leaves either the old contents or the new, never a truncated file.
- A corrupt, hand-edited or unknown-shaped file falls back to defaults instead of throwing.
  Settings are read before anything else starts, so the failure that matters is not a wrong
  value but an app that will not open.
- Theme preference with three options — system, light, dark. Not a two-state toggle:
  "follow the desktop" is a real preference a toggle cannot express, and pinning whatever
  the user happened to be looking at is not the same thing.
- Removed the hardcoded `data-theme`, so absence of the attribute now means "follow the
  system", which is exactly what the stylesheet was already written for.

**Verified:** 387 tests (10 new), typecheck, lint, build clean. Rendered under a simulated
light desktop: with the preference on `system` the body computed to `#F6F8FC` — the light
palette rendering for the first time — and choosing Dark pinned `#0B1220`. The light theme
looks right: white cards, readable hierarchy, status colours intact.

The splash keeps its hardcoded dark on purpose. It is a branded moment built around a logo
with a glow drawn for a navy background.

**Next up**

1. **Exec terminal** — now genuinely next. Transport first (worker streams are one-way),
   then xterm.js, which the project's own stack already names.
2. **Language preference** — i18n detects the system language with no way to override it;
   the settings surface now exists to host the choice.
3. **Stats in the container list** — a CPU column, now that the plumbing exists.
4. **Wizard create path against a real engine** — still unexercised; needs consent.

## Iteration 3 — live container stats (2026-07-21)

**Why this, not exec:** the log said exec next, but exec needs a new runtime dependency
*and* bidirectional worker plumbing, and its first half ships nothing a user can see. Stats
reuses the streaming pattern already built, adds no dependency, and drops straight into the
panel from iteration 2. Higher value per unit of risk; exec keeps its place after it.

**Changed**

- `createStatsDecoder` plus the arithmetic that makes engine counters readable: CPU as a
  percentage of the whole host (delta against the previous sample, scaled by cores) and
  memory as a working set (raw `usage` counts reclaimable page cache, which makes an idle
  container look like it holds hundreds of megabytes — cgroup v2 calls it `inactive_file`,
  v1 `cache`).
- Stats streams are **shared per container**, unlike logs. Every watcher wants the same
  samples from the moment they attach, so one engine connection serves all of them; logs
  stay per-subscription because a joiner expects its own `tail` replayed.
- `StatsPanel` as a third tab: CPU, memory against limit, network and disk totals, a CPU
  sparkline drawn from the session's own samples, and process count. Values update in place
  with tabular figures so nothing shifts as they change.

**Verified:** 377 tests (17 new), typecheck, lint, build clean. Sampled the running Shopware
container on the live engine: 1190 MB of 33.6 GB (3.5%), 157 processes, real CPU deltas.

**A test caught a real bug in my own code.** With `precpu_stats` absent — the first sample of
any stream — the delta was computed against zero, measuring usage against the machine's
entire uptime and producing a confident, fabricated 8%. Now returns 0, because there is no
rate without a baseline. The live run shows exactly that: first sample 0.00%, then 2.12%.
This is the kind of error that never surfaces as a crash; it just quietly lies.

**Next up**

1. **Exec terminal** — transport first (worker streams are one-way today), then xterm.js UI.
   The dependency is already named in the project's own stack, so it is pre-sanctioned.
2. **Persistence** — `better-sqlite3` for saved connections and UI prefs; still unused, so
   nothing survives a restart.
3. **Stats in the container list** — a CPU column now that the plumbing exists.
4. **Wizard create path against a real engine** — still unexercised; needs consent.

## Iteration 2 — container details (2026-07-21)

**Why this:** `containers:inspect` was fully built and unreachable — channel, Zod schema,
`mapInspect`, a `ContainerDetail` type carrying exit code, OOM flag, restart count, mounts
and env names, 14 passing tests — and no code in the renderer ever called it. The richest
data in the app could not be seen, and clicking a container row did nothing.

**Changed**

- Fixed a real hole in the mapper first: `mapInspect` returned `ports: []` unconditionally.
  Inspect reports ports in a different shape from the list endpoint (`{"80/tcp": [{HostIp,
  HostPort}]}`, `null` when exposed but unpublished), so `toInspectPorts` now maps it, keeps
  exposed-but-unpublished ports, and reuses the dual-stack dedupe. Six tests.
- `DetailPanel`: state and identity, network, mounts, environment. Exit code and OOM lead,
  because those are the two facts behind "why did this die". Env variables are listed by
  **name only** with a line saying why — inspect returns their values, container
  environments routinely hold credentials, and the main process never sends them across.
- Details and logs now share one side panel with a tab switch, rather than two panels
  competing for the same edge. The `logs` store became `container-panel` with a `view`.
- A container's name is now a button — clicking a row's identity to see what it is beats
  hunting for an info icon.

**Verified:** 360 tests (6 new), typecheck, lint, build clean. Rendered through Electron and
probed the DOM: exit code, OOM line, restart count and env names all present, `hunter2`-style
values absent, both tabs rendered.

The render caught a real bug the type checker could not: with the panel open the table's
fixed columns compressed past their content and **overlapped** instead of scrolling. Fixed
with a `min-w` floor so the list scrolls under the panel. This is the second time rendering
found something tests could not — it stays part of the loop.

**Next up**

1. **Exec terminal** — last major streaming surface. Needs bidirectional worker plumbing
   (today's streams are worker→renderer only) plus xterm.js as a new runtime dependency, so
   it is worth splitting: transport and main-side service first, terminal UI second.
2. **Container stats** — CPU/memory/net/block IO, same worker pattern as logs.
3. **Persistence** — `better-sqlite3` for saved connections and UI prefs; declared in the
   architecture, still unused, so nothing survives a restart.
4. **Wizard create path against a real engine** — still unexercised; needs consent to create.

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
pulled `mariadb:11.8` — 19 progress frames, all ratios within 0–1 — and a nonexistent
reference correctly returned `not-found` rather than reporting success.

**Correction (found in iteration 12).** This entry originally claimed the pull downloaded
nothing because the image was already present. That was wrong. The registry held a newer
digest for `mariadb:11.8`, so the pull fetched roughly 466 MB, moved the tag, and left the
previous image dangling at 455 MB on the owner's disk. "Already present" describes a tag,
not an image — a pull of an existing tag can still transfer a new image, which is the whole
point of pulling. The claim was made from an assumption about what the command would do
rather than from checking what it did. That last case matters: the engine reports pull failures *inside*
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
