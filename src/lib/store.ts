import { createCheckoutSessionService } from "./checkoutSession";
import { InMemorySessionStore } from "./sessionStore";
import { InMemoryInventoryService } from "./inventory";
import { InMemoryPaymentService } from "./payment";

/**
 * Process-wide singletons. A Next.js dev/prod server keeps one Node process per
 * instance, so module-level state here persists across requests and across the
 * API routes and the two page surfaces — this is the in-memory stand-in for a
 * shared DB. It would not survive a serverless cold start or multiple
 * instances; see README tradeoffs.
 */
const sessionStore = new InMemorySessionStore();
const inventoryService = new InMemoryInventoryService();
const paymentService = new InMemoryPaymentService();

export const checkoutSessionService = createCheckoutSessionService({
  store: sessionStore,
  inventory: inventoryService,
  payment: paymentService,
});

/** Live remaining count for a listing, reflecting any holds already taken. */
export function getLiveAvailability(listingId: string): number {
  return inventoryService.availableFor(listingId);
}
