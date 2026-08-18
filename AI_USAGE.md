# AI Usage

This project was built with Claude Code (Sonnet 5), directed by a written
spec that specified the state model, the API surface, the required
fan-visible state changes, and the build order (state machine + tests first,
confirmed passing, before any page/UI code). This document is about how that
output was checked, not just that it was generated.

## Where AI was used

- The entire implementation: `src/lib/*`, the API routes, the two page
  surfaces, the test suite, the demo script, and this documentation.
- Planning: a written implementation plan
  (`docs/superpowers/plans/2026-08-18-checkout-continuity.md`) was produced
  and self-reviewed against the spec (a checklist mapping every spec
  requirement to a task) before any code was written.

## Why

Speed, for a slice this size, under a "keep it runnable at every step"
constraint — but the architecture decisions (state machine shape, what's
behind the `SessionStore`/`InventoryService`/`PaymentService` interfaces,
where idempotency lives, TDD-first ordering) came from the spec, not from
letting the model improvise. AI fluency here means directing the tool and
checking its work, not accepting the first thing it produced.

## How outputs were validated or challenged

**TDD was enforced literally, not just claimed.** The failing test file
(`tests/checkoutSession.test.ts`) was written and run *before*
`src/lib/checkoutSession.ts` existed:

```
FAIL  tests/checkoutSession.test.ts
Error: Cannot find module '../src/lib/checkoutSession'
```

Only after confirming that failure was for the right reason (missing module,
not a typo) was the implementation written, then re-run to confirm all tests
passed. This matters here specifically because it's easy for an LLM to
write a test and an implementation together and have the test pass on the
first try for the wrong reason (e.g. asserting on a mock instead of real
behavior). Watching the RED step first is what rules that out.

**The idempotency claim was made to fail before it was trusted.** "Two
devices completing the same session produce one order" is exactly the kind
of property that *looks* satisfied by code that doesn't actually satisfy it
under concurrency. Rather than accept the implementation's own reasoning
about why it's safe, the test suite includes a case that runs two
`completeSession()` calls through `Promise.all` with two different
idempotency keys and asserts two things: the returned order IDs are
identical, *and* `inventory.availableFor(listingId)` reflects only one
commit (not two). The second assertion is the one that would actually catch
a race — a bug that produced two orders but only checked order-ID equality
on a broken implementation could still coincidentally pass if the mock/stub
allowed double-charging silently. Checking the inventory side effect closes
that gap.

**A real bug was found by manually exercising the running app, not by
trusting green tests.** After the API routes and both page surfaces were
built and the unit tests were still green, I created a session through the
browser (the listing-picker page, which uses a Server Action) and then
`curl`'d `GET /api/session/:id` for that same session ID:

```
$ curl http://localhost:3100/api/session/f2a42a40-...
{"error":"Session not found: f2a42a40-..."}
```

The unit tests couldn't have caught this — they exercise
`checkoutSessionService` directly in one process, never through Next.js's
actual page/action/route-handler machinery. Only running the real dev server
and hitting both entry points surfaced it. The root cause: Next.js compiles
Server Components/Server Actions and Route Handlers as separate module
graphs, so the module-level singleton in `src/lib/store.ts` wasn't actually
shared between "a session created via the page" and "a session read via the
API" — two different in-memory instances of the same class. This directly
threatens the assignment's core requirement (resume across surfaces), so it
was worth stopping to fix rather than working around.

The fix — route every frontend read/write through the API layer via `fetch`,
so Route Handlers are the only code touching the store — was verified by
repeating the exact failing scenario end to end in the browser: created a
session on web, opened the mobile deep link in a second tab, confirmed via
`curl` that the API now saw it, forced a price change via
`POST /api/session/:id/price-change`, confirmed the re-confirm banner showed
on both tabs after refresh, completed on the web tab, and confirmed the
mobile tab showed the identical order ID after a refresh — not just that the
build succeeded.

**A second real bug was reported by a user, not caught by the suite,
because the suite tests the wrong unit of correctness for this class of
bug.** After the picker page was live, the user reported: open a listing,
follow the mobile deep link without completing checkout, go back to the
picker — and the count had dropped further than expected. Before writing
any code, I gathered evidence instead of guessing: `curl`'d `GET
/api/session/:id` for each of my own leftover test sessions and found
several still marked `ACTIVE` in the store with `expiresAt` already in the
past. The moment each one was individually read, it flipped to `EXPIRED` and
released its hold — `listing-1`'s live availability jumped from 0 to 3
immediately, with no other code change. That confirmed the mechanism before
I touched anything: TTL re-evaluation was per-session and lazy (see the
state-machine section above), so an abandoned checkout's inventory hold
stayed stuck until *that specific session* was read again — invisible to
every other fan checking the listing. The existing `checkoutSession.test.ts`
suite couldn't have caught this because every test in it reads back the one
session it just acted on; none of them modeled "a second, unrelated read
(the picker page) should see the effect of an abandoned session's TTL
lapsing." Fixed test-first — `sweepExpired()` plus two new test cases (one
proving an abandoned, TTL'd session's hold gets released without anyone
reading that session directly, one proving a still-live session is left
alone) — then wired into `GET /api/listings` and `POST /api/session` so
every catalog view or checkout attempt reconciles stale holds first. Verified
against the exact same live server state that reproduced the report (`curl
/api/listings` before and after), not just the new unit tests.

**Lint caught a purity bug the first draft introduced.** ESLint's
`react-hooks/purity` rule flagged `Date.now()` being called inside a
`useRef` initializer (a fallback branch for environments without
`crypto.randomUUID()`) as an impure call during render. Rather than suppress
the rule, the fallback was removed — `crypto.randomUUID()` is available in
every environment this prototype targets, so the "impure" branch was
unnecessary complexity as well as a real lint violation.

**Type-checking and linting were run after each task, not once at the end**
(`npx tsc --noEmit`, `npm run lint`), so type and lint errors were caught
next to the change that introduced them rather than discovered in a batch
later.

## What was *not* independently re-derived

The price-change and expiration *product* framing (what a fan should see,
when a re-confirm should be required) came from the spec as given and was
implemented as specified; it wasn't independently researched or second-guessed
against real checkout-flow UX research. If this were a real feature, that
framing deserves its own validation (usability testing on the re-confirm
step, for instance) beyond what a take-home allows.
