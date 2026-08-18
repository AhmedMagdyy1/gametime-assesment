import { randomUUID } from "crypto";
import type { SessionStore } from "./sessionStore";
import type { InventoryService } from "./inventory";
import type { PaymentService } from "./payment";
import { getListing } from "./listings";
import { emitEvent } from "./events";
import {
  type CheckoutSession,
  type Order,
  ListingNotFoundError,
  SessionNotFoundError,
  SessionNotActiveError,
  PriceChangedError,
  PaymentFailedError,
} from "./types";

export const DEFAULT_TTL_MS = 15 * 60 * 1000;

const OPEN_STATES = new Set(["ACTIVE", "PENDING_PAYMENT"]);

export interface CheckoutSessionDeps {
  store: SessionStore;
  inventory: InventoryService;
  payment: PaymentService;
  ttlMs?: number;
  now?: () => Date;
}

export interface CompleteSessionOptions {
  idempotencyKey: string;
  expectedPriceCents: number;
  simulatePaymentFailure?: boolean;
}

export interface GetSessionResult {
  session: CheckoutSession;
  valid: boolean;
}

export function createCheckoutSessionService(deps: CheckoutSessionDeps) {
  const { store, inventory, payment } = deps;
  const ttlMs = deps.ttlMs ?? DEFAULT_TTL_MS;
  const nowFn = deps.now ?? (() => new Date());

  const orders = new Map<string, Order>();
  const idempotencyCache = new Map<string, Order>();
  const inFlightCompletions = new Map<string, Promise<Order>>();

  /**
   * If `session`'s TTL has lapsed while it's still ACTIVE/PENDING_PAYMENT,
   * transitions it to EXPIRED and releases its inventory hold. Shared by
   * `loadAndReevaluate` (one session, on demand — a fan reopening a link)
   * and `sweepExpired` (all sessions — reconciles holds abandoned checkouts
   * are still sitting on, which nobody may ever read again).
   */
  async function expireIfPastTtl(session: CheckoutSession): Promise<CheckoutSession> {
    const now = nowFn();
    const isPastTtl = now.getTime() >= new Date(session.expiresAt).getTime();

    if (!OPEN_STATES.has(session.state) || !isPastTtl) {
      return session;
    }

    const expired: CheckoutSession = {
      ...session,
      state: "EXPIRED",
      updatedAt: now.toISOString(),
    };
    if (session.inventoryHoldId) {
      await inventory.release(session.inventoryHoldId);
    }
    store.save(expired);
    emitEvent("session_expired", session.id, {});
    return expired;
  }

  /** Re-reads a session and, if its TTL has lapsed, transitions it to EXPIRED. */
  async function loadAndReevaluate(sessionId: string): Promise<CheckoutSession> {
    const session = store.get(sessionId);
    if (!session) {
      throw new SessionNotFoundError(sessionId);
    }
    return expireIfPastTtl(session);
  }

  /**
   * Reconciles every outstanding session against its TTL, releasing
   * inventory for any that lapsed. Without this, a session's hold only gets
   * released the next time someone happens to read that specific session —
   * an abandoned checkout nobody revisits can hold inventory hostage from
   * other fans indefinitely. Call this before reporting live availability.
   */
  async function sweepExpired(): Promise<void> {
    for (const session of store.all()) {
      if (OPEN_STATES.has(session.state)) {
        await expireIfPastTtl(session);
      }
    }
  }

  async function createSession(
    listingId: string,
    quantity = 1,
  ): Promise<CheckoutSession> {
    const listing = getListing(listingId);
    if (!listing) {
      throw new ListingNotFoundError(listingId);
    }

    const holdId = await inventory.hold(listingId, quantity);
    const now = nowFn();

    const session: CheckoutSession = {
      id: randomUUID(),
      listingId,
      quantity,
      priceCentsAtCreation: listing.priceCents,
      currentPriceCents: listing.priceCents,
      priceChangedAt: null,
      priceAcknowledged: true,
      state: "ACTIVE",
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
      inventoryHoldId: holdId,
      orderId: null,
      failureReason: null,
    };

    store.save(session);
    emitEvent("session_created", session.id, { listingId, quantity });
    return session;
  }

  async function getSession(sessionId: string): Promise<GetSessionResult> {
    const session = await loadAndReevaluate(sessionId);
    emitEvent("session_resumed", sessionId, { state: session.state });

    const priceChanged = session.currentPriceCents !== session.priceCentsAtCreation;
    if (priceChanged && !session.priceAcknowledged) {
      emitEvent("price_change_shown", sessionId, {
        oldPriceCents: session.priceCentsAtCreation,
        newPriceCents: session.currentPriceCents,
      });
    }

    return { session, valid: OPEN_STATES.has(session.state) };
  }

  async function applyPriceChange(
    sessionId: string,
    newPriceCents: number,
  ): Promise<CheckoutSession> {
    const session = await loadAndReevaluate(sessionId);
    if (!OPEN_STATES.has(session.state)) {
      throw new SessionNotActiveError(session.state);
    }

    const updated: CheckoutSession = {
      ...session,
      currentPriceCents: newPriceCents,
      priceChangedAt: nowFn().toISOString(),
      priceAcknowledged: false,
      updatedAt: nowFn().toISOString(),
    };
    store.save(updated);
    return updated;
  }

  async function performCompletion(
    sessionId: string,
    opts: CompleteSessionOptions,
  ): Promise<Order> {
    const session = await loadAndReevaluate(sessionId);

    if (session.state === "COMPLETED") {
      const order = session.orderId ? orders.get(session.orderId) : undefined;
      if (!order) {
        throw new Error(`Order missing for completed session ${sessionId}`);
      }
      return order;
    }

    if (!OPEN_STATES.has(session.state)) {
      throw new SessionNotActiveError(session.state);
    }

    if (session.currentPriceCents !== opts.expectedPriceCents) {
      throw new PriceChangedError(opts.expectedPriceCents, session.currentPriceCents);
    }

    const pending: CheckoutSession = {
      ...session,
      state: "PENDING_PAYMENT",
      updatedAt: nowFn().toISOString(),
    };
    store.save(pending);

    const chargeResult = await payment.charge(
      pending.currentPriceCents * pending.quantity,
      { simulateFailure: opts.simulatePaymentFailure },
    );

    if (!chargeResult.success) {
      const failed: CheckoutSession = {
        ...pending,
        state: "FAILED",
        failureReason: "payment_declined",
        updatedAt: nowFn().toISOString(),
      };
      if (pending.inventoryHoldId) {
        await inventory.release(pending.inventoryHoldId);
      }
      store.save(failed);
      emitEvent("checkout_failed", sessionId, { reason: "payment_declined" });
      throw new PaymentFailedError(sessionId);
    }

    const order: Order = {
      id: randomUUID(),
      sessionId,
      listingId: pending.listingId,
      quantity: pending.quantity,
      priceCents: pending.currentPriceCents,
      createdAt: nowFn().toISOString(),
      idempotencyKey: opts.idempotencyKey,
    };
    orders.set(order.id, order);

    const completed: CheckoutSession = {
      ...pending,
      state: "COMPLETED",
      orderId: order.id,
      priceAcknowledged: true,
      updatedAt: nowFn().toISOString(),
    };
    if (pending.inventoryHoldId) {
      await inventory.commit(pending.inventoryHoldId);
    }
    store.save(completed);
    emitEvent("checkout_completed", sessionId, { orderId: order.id });
    return order;
  }

  async function completeSession(
    sessionId: string,
    opts: CompleteSessionOptions,
  ): Promise<Order> {
    const cached = idempotencyCache.get(opts.idempotencyKey);
    if (cached) {
      return cached;
    }

    let inFlight = inFlightCompletions.get(sessionId);
    if (!inFlight) {
      inFlight = performCompletion(sessionId, opts).finally(() => {
        inFlightCompletions.delete(sessionId);
      });
      inFlightCompletions.set(sessionId, inFlight);
    }

    const order = await inFlight;
    idempotencyCache.set(opts.idempotencyKey, order);
    return order;
  }

  function getOrder(orderId: string): Order | undefined {
    return orders.get(orderId);
  }

  return {
    createSession,
    getSession,
    applyPriceChange,
    completeSession,
    getOrder,
    sweepExpired,
  };
}

export type CheckoutSessionService = ReturnType<typeof createCheckoutSessionService>;
