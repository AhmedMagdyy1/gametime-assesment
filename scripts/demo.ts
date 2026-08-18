/**
 * Scripted walkthrough of the checkout-continuity flow, run against the same
 * lib code the app uses (imported directly — this script is its own Node
 * process, so there's no cross-layer module isolation to worry about, unlike
 * the running Next.js dev server; see AI_USAGE.md / README for that story).
 *
 * Run with: npm run demo
 */
import { checkoutSessionService } from "../src/lib/store";
import { getEvents } from "../src/lib/events";

function log(heading: string) {
  console.log(`\n=== ${heading} ===`);
}

async function main() {
  log("1. Fan starts a checkout on web");
  const session = await checkoutSessionService.createSession("listing-1", 1);
  console.log(`session ${session.id} created — state=${session.state} price=${session.currentPriceCents}`);

  log("2. Fan resumes the SAME session on a second surface (mobile)");
  const resumed = await checkoutSessionService.getSession(session.id);
  console.log(`resumed on mobile — state=${resumed.session.state} valid=${resumed.valid}`);

  log("3. Price changes while the fan was away");
  await checkoutSessionService.applyPriceChange(session.id, session.priceCentsAtCreation + 2_000);
  const afterPriceChange = await checkoutSessionService.getSession(session.id);
  console.log(
    `fan reopens the session — sees old price ${afterPriceChange.session.priceCentsAtCreation}, new price ${afterPriceChange.session.currentPriceCents}`,
  );

  log("3a. Completing at the stale (remembered) price is rejected");
  try {
    await checkoutSessionService.completeSession(session.id, {
      idempotencyKey: "stale-attempt",
      expectedPriceCents: session.priceCentsAtCreation,
    });
  } catch (err) {
    console.log(`rejected as expected: ${(err as Error).message}`);
  }

  log("4. Two devices resume and both hit \"Complete purchase\" around the same time");
  const [orderFromWeb, orderFromMobile] = await Promise.all([
    checkoutSessionService.completeSession(session.id, {
      idempotencyKey: "web-device-key",
      expectedPriceCents: afterPriceChange.session.currentPriceCents,
    }),
    checkoutSessionService.completeSession(session.id, {
      idempotencyKey: "mobile-device-key",
      expectedPriceCents: afterPriceChange.session.currentPriceCents,
    }),
  ]);
  console.log(`web got order   ${orderFromWeb.id}`);
  console.log(`mobile got order ${orderFromMobile.id}`);
  console.log(
    orderFromWeb.id === orderFromMobile.id
      ? "same order on both devices — idempotency held"
      : "MISMATCH — idempotency broken",
  );

  const final = await checkoutSessionService.getSession(session.id);
  console.log(`final session state: ${final.session.state}`);

  log("Event log emitted during this run");
  for (const event of getEvents()) {
    console.log(`${event.timestamp}  ${event.type.padEnd(20)} session=${event.sessionId}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
