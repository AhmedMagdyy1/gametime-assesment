# Gametime — Checkout Continuity Prototype

A focused end-to-end slice: a fan starts a checkout on one surface, resumes it
on another, and never ends up with a duplicate order, a stale inventory hold,
or a silently-applied price change.

This is **not** a full checkout clone. There's no real payment, inventory, or
auth system, no cart, no multi-item flow. The scope is deliberately narrow so
the state model underneath it can be correct.

## What you get

- A `CheckoutSession` state machine (`src/lib/checkoutSession.ts`) that is the
  single source of truth for a checkout, held behind a `SessionStore`
  interface.
- Two page surfaces — a web checkout page and a simulated mobile deep link —
  that both read and act on the same session through the same API.
- Idempotent completion: two devices racing to finish the same checkout
  produce exactly one order.
- TTL-based expiration and a price-change re-confirmation gate, both
  fan-visible on either surface.
- 10 Vitest tests covering the state machine, and a scripted demo
  (`npm run demo`) that walks the whole story without a browser.

## Running it

```bash
npm install
npm test        # state machine tests
npm run demo    # scripted walkthrough, no server needed
npm run dev     # http://localhost:3000
```

With the dev server running:

1. Open `http://localhost:3000`, pick a listing, click **Start checkout**.
   You land on `/checkout/:id`.
2. Copy the `/m/checkout/:id` link shown on that page into a second tab —
   that's the "second device."
3. Simulate a price change from a terminal:
   ```bash
   curl -X POST http://localhost:3000/api/session/<id>/price-change \
     -H "Content-Type: application/json" -d '{"newPriceCents": 20900}'
   ```
   Click **Check for updates** / **Refresh** on either surface to see the
   old vs. new price and the re-confirm gate.
4. Click **Complete purchase** on either surface. Refresh the other — same
   order ID, same `COMPLETED` state.

## The checkout session state model

```mermaid
stateDiagram-v2
    [*] --> ACTIVE: createSession (holds inventory, sets expiresAt)
    ACTIVE --> PENDING_PAYMENT: completeSession() starts
    PENDING_PAYMENT --> COMPLETED: payment succeeds (commits hold, creates order)
    PENDING_PAYMENT --> FAILED: payment declined (releases hold)
    ACTIVE --> EXPIRED: now >= expiresAt, evaluated on read (releases hold)
    PENDING_PAYMENT --> EXPIRED: now >= expiresAt, evaluated on read (releases hold)
    COMPLETED --> [*]
    FAILED --> [*]
    EXPIRED --> [*]
```

Design choices baked into this:

- **No cron job.** Expiration isn't a background timer — every read
  (`getSession`) and every write (`completeSession`, `applyPriceChange`) first
  calls `loadAndReevaluate`, which checks `now >= expiresAt` and transitions
  `ACTIVE`/`PENDING_PAYMENT` → `EXPIRED` in place, releasing the inventory
  hold, before doing anything else.

  Per-session laziness alone isn't enough, though: it originally meant a
  session nobody ever revisits keeps its inventory hold stuck past its TTL,
  since nothing was reading *that specific session* to trigger the
  transition — and that hold is invisible to other fans checking the
  listing's availability, which is exactly the "stale inventory" failure
  mode the brief calls out. Fixed with `sweepExpired()`
  (`src/lib/checkoutSession.ts`), which reconciles *every* outstanding
  session against its TTL — called before `GET /api/listings` and
  `POST /api/session` compute availability, so an abandoned checkout's hold
  is reclaimed the next time anyone looks at the catalog, not only if
  someone happens to reopen that exact abandoned session. Caught by manual
  testing, not the original test suite — see `AI_USAGE.md`.
- **The store never contains business logic.** `SessionStore` is `get`/`save`
  only. All transition rules live in `checkoutSession.ts`, so there's exactly
  one place that can move a session between states.
- **Terminal states are truly terminal.** Once `COMPLETED`, `FAILED`, or
  `EXPIRED`, nothing mutates the session state again — `completeSession`
  called against a `COMPLETED` session returns the existing order instead of
  attempting a new transition.

## How web and mobile resume the same session

Both `/checkout/[id]` (web) and `/m/checkout/[id]` (mobile) are Server
Components that fetch `GET /api/session/:id` — **the same API route** — for
their initial render, and a shared client hook (`useCheckoutSession`, used by
both surfaces' client components) hits the same route for refreshes and
`POST /api/session/:id/complete` for completion. There's no surface-specific
session logic; the two pages differ only in layout and copy.

That "same API route" choice was not incidental. **While building this I
found that Next.js compiles Server Components/Server Actions and Route
Handlers as separate module graphs** — a session created via a page's Server
Action was invisible to `GET /api/session/:id` even though both were served
by the same `next dev` process. A plain module-level singleton
(`src/lib/store.ts`) is not reliably shared across that boundary. The fix:
Route Handlers are the *only* code that imports `checkoutSessionService`
directly; the page components and the one Server Action
(`src/app/actions.ts`) reach it exactly the way an external client would —
over HTTP, via `fetch` against an absolute URL built from `next/headers()`
(see `src/lib/apiBaseUrl.ts`). See `AI_USAGE.md` for how this was found and
verified. `scripts/demo.ts` is unaffected — it's a standalone Node process
with one module graph, so it imports the lib directly.

## Stale inventory, price changes, duplicate completion

**Stale inventory / expiration.** `createSession` holds inventory
synchronously before the session exists. TTL expiration (default 15 minutes)
is re-evaluated lazily on every read/write, as above — the fan sees
`EXPIRED` with a "session expired, restart" affordance, and the hold has
already been released back to the pool by the time they see it.

**Price changes.** `applyPriceChange` (simulating an upstream price update)
sets `currentPriceCents` and flips `priceAcknowledged` to `false`; it never
touches `state`. `completeSession` always requires the caller to pass
`expectedPriceCents`, and rejects with a `PriceChangedError` (old price, new
price) if it doesn't match `currentPriceCents` — the session's state doesn't
change on this rejection, so the fan can review and retry. The UI enforces an
explicit "I see the new price — continue" step before the complete button is
enabled; there is no code path that completes a session at a price the fan
didn't just see.

**Duplicate completion.** Two layers:

1. **Client-retry dedupe.** Each device/tab mints its own idempotency key
   (`crypto.randomUUID()`, held for the tab's lifetime). If the same key hits
   `completeSession` twice — a network retry — the second call returns the
   cached order without re-running any logic.
2. **Cross-device single-flight.** `completeSession` keeps a
   `Map<sessionId, Promise<Order>>` of in-flight completions. The first call
   for a session creates the promise and stores it *synchronously*, before
   any `await`; a concurrent call for the same session (different device,
   different idempotency key) finds that promise already there and joins it
   instead of starting its own. Both callers resolve to the identical
   `Order`. This relies on the store being a single in-process `Map` — see
   Tradeoffs.

This is exercised directly in `tests/checkoutSession.test.ts` ("resolves
concurrent completions from two devices to a single order and a single
inventory commit") via two `completeSession` calls wrapped in `Promise.all`,
asserting both the returned order IDs and the inventory count are identical
— i.e. the hold was committed exactly once, not twice.

## Tradeoffs

- **In-memory, single-process store.** Fine for a prototype and for
  `next dev`; would not survive a serverless deployment with multiple
  instances, or a restart. The single-flight completion guard and the
  module-graph fix above both depend on "one process, one Node module
  instance" — a real deployment would need a real datastore plus a real
  distributed lock (e.g. a `SELECT ... FOR UPDATE` / conditional write, or a
  Redis lock) instead of an in-memory `Map`.
- **No polling / push.** A device only sees a state change (price change,
  expiration, the other device completing) when it explicitly re-fetches
  (page reload or the "Check for updates" / "Refresh" button). No
  WebSocket/SSE/polling loop. Reasonable for a checkout window measured in
  minutes; not for a "watch it update live" experience.
- **One item per session, no cart.** `quantity` exists but there's no
  multi-listing cart, no seat selection, no promo codes.
- **Payment and inventory are both trivial stubs.** `PaymentService.charge`
  always succeeds unless told to simulate failure; `InventoryService` is a
  single in-memory counter per listing with no overselling protection beyond
  the hold/release/commit calls being correctly ordered.
- **No auth.** Anyone with a session ID (a GUID) can view or complete that
  session. A real system would tie sessions to a fan identity and check
  ownership before allowing reads/writes across surfaces.
- **Event log is in-memory and unbounded.** Fine for a demo; would need
  rotation or a real sink (see Instrumentation below) in production.

## Instrumentation

`src/lib/events.ts` is a tiny in-memory event log (`emitEvent` / `getEvents`,
also `console.log`s each event) firing: `session_created`, `session_resumed`,
`price_change_shown`, `checkout_completed`, `session_expired`. `npm run demo`
prints the full log at the end of its run so you can see the sequence for one
walkthrough.

How I'd use these to measure continuity's effect on conversion: join
`session_created` → `checkout_completed` per session to get a completion
rate, then segment by whether a session saw more than one distinct
`session_resumed` event (proxy for "resumed on a different device/surface")
before completing. Compare completion rate and time-to-complete for
single-surface vs. multi-surface sessions. `price_change_shown` sessions are
a natural cohort to watch separately — completion rate for sessions that saw
a price change and still completed vs. `session_expired` rate for sessions
that saw one and didn't come back tells you whether the re-confirm UX is
costing conversions. In a real system these events would go to a proper
analytics pipeline (not `console.log`) with the session ID as the join key
against whatever downstream funnel/attribution tooling exists.

## What I'd do differently with more time

- Replace the in-memory store with a real datastore behind the same
  `SessionStore` interface, and replace the single-flight `Map` with a
  proper distributed lock — the interface boundary is already there, only
  the implementation would change.
- Push-based updates (SSE or a short poll) so a second device reflects a
  completion/expiration/price-change without the fan having to tap refresh.
- A "resume anywhere" landing page independent of session ID — right now a
  fan needs the literal `/checkout/:id` or `/m/checkout/:id` link; a real
  product would tie sessions to an authenticated fan and let them resume from
  "your account" without needing the link at all.
- Multi-item carts and a real seat/quantity selection flow.
- Structured logging/metrics instead of an in-memory array, and the
  conversion-analysis join described above actually wired up.
