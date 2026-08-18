import { describe, it, expect, beforeEach } from "vitest";
import {
  createCheckoutSessionService,
  DEFAULT_TTL_MS,
} from "../src/lib/checkoutSession";
import { InMemorySessionStore } from "../src/lib/sessionStore";
import { InMemoryInventoryService } from "../src/lib/inventory";
import { InMemoryPaymentService } from "../src/lib/payment";
import { clearEvents, getEvents } from "../src/lib/events";
import { PriceChangedError, SessionNotActiveError } from "../src/lib/types";

function buildService(startMs = Date.now()) {
  let current = startMs;
  const store = new InMemorySessionStore();
  const inventory = new InMemoryInventoryService();
  const payment = new InMemoryPaymentService();
  const service = createCheckoutSessionService({
    store,
    inventory,
    payment,
    now: () => new Date(current),
  });
  return {
    service,
    inventory,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

beforeEach(() => {
  clearEvents();
});

describe("createSession", () => {
  it("creates an ACTIVE session and holds inventory for the listing", async () => {
    const { service, inventory } = buildService();

    const session = await service.createSession("listing-1", 1);

    expect(session.state).toBe("ACTIVE");
    expect(session.currentPriceCents).toBe(18_900);
    expect(inventory.availableFor("listing-1")).toBe(3);
  });
});

describe("happy path", () => {
  it("moves ACTIVE -> PENDING_PAYMENT -> COMPLETED and produces an order", async () => {
    const { service } = buildService();
    const session = await service.createSession("listing-2", 1);

    const order = await service.completeSession(session.id, {
      idempotencyKey: "key-1",
      expectedPriceCents: session.currentPriceCents,
    });

    const { session: resumed } = await service.getSession(session.id);
    expect(resumed.state).toBe("COMPLETED");
    expect(resumed.orderId).toBe(order.id);
    expect(order.priceCents).toBe(24_500);
  });
});

describe("expiration", () => {
  it("marks an ACTIVE session EXPIRED once past its TTL and releases the inventory hold", async () => {
    const { service, inventory, advance } = buildService();
    const session = await service.createSession("listing-1", 1);
    expect(inventory.availableFor("listing-1")).toBe(3);

    advance(DEFAULT_TTL_MS + 1_000);
    const { session: resumed, valid } = await service.getSession(session.id);

    expect(resumed.state).toBe("EXPIRED");
    expect(valid).toBe(false);
    expect(inventory.availableFor("listing-1")).toBe(4);
  });

  it("rejects completion of an expired session", async () => {
    const { service, advance } = buildService();
    const session = await service.createSession("listing-1", 1);

    advance(DEFAULT_TTL_MS + 1_000);

    await expect(
      service.completeSession(session.id, {
        idempotencyKey: "k",
        expectedPriceCents: session.currentPriceCents,
      }),
    ).rejects.toThrow(SessionNotActiveError);
  });
});

describe("price change", () => {
  it("rejects completion at a stale price and succeeds once the caller re-confirms the new price", async () => {
    const { service } = buildService();
    const session = await service.createSession("listing-1", 1);

    await service.applyPriceChange(session.id, 20_900);

    await expect(
      service.completeSession(session.id, {
        idempotencyKey: "k1",
        expectedPriceCents: session.priceCentsAtCreation,
      }),
    ).rejects.toThrow(PriceChangedError);

    const { session: resumed } = await service.getSession(session.id);
    expect(resumed.currentPriceCents).toBe(20_900);
    expect(resumed.state).toBe("ACTIVE");

    const order = await service.completeSession(session.id, {
      idempotencyKey: "k2",
      expectedPriceCents: 20_900,
    });
    expect(order.priceCents).toBe(20_900);
  });

  it("emits price_change_shown once the fan resumes and sees the new price", async () => {
    const { service } = buildService();
    const session = await service.createSession("listing-1", 1);

    await service.applyPriceChange(session.id, 20_900);
    await service.getSession(session.id);

    const types = getEvents().map((event) => event.type);
    expect(types).toContain("price_change_shown");
  });
});

describe("idempotent completion", () => {
  it("returns the same order for a repeated idempotency key", async () => {
    const { service } = buildService();
    const session = await service.createSession("listing-1", 1);

    const order1 = await service.completeSession(session.id, {
      idempotencyKey: "same-key",
      expectedPriceCents: session.currentPriceCents,
    });
    const order2 = await service.completeSession(session.id, {
      idempotencyKey: "same-key",
      expectedPriceCents: session.currentPriceCents,
    });

    expect(order2.id).toBe(order1.id);
  });

  it("returns the same order when a second device completes with a different idempotency key", async () => {
    const { service } = buildService();
    const session = await service.createSession("listing-1", 1);

    const order1 = await service.completeSession(session.id, {
      idempotencyKey: "device-a",
      expectedPriceCents: session.currentPriceCents,
    });
    const order2 = await service.completeSession(session.id, {
      idempotencyKey: "device-b",
      expectedPriceCents: session.currentPriceCents,
    });

    expect(order2.id).toBe(order1.id);
  });

  it("resolves concurrent completions from two devices to a single order and a single inventory commit", async () => {
    const { service, inventory } = buildService();
    const session = await service.createSession("listing-1", 1);

    const [orderA, orderB] = await Promise.all([
      service.completeSession(session.id, {
        idempotencyKey: "device-a",
        expectedPriceCents: session.currentPriceCents,
      }),
      service.completeSession(session.id, {
        idempotencyKey: "device-b",
        expectedPriceCents: session.currentPriceCents,
      }),
    ]);

    expect(orderA.id).toBe(orderB.id);
    expect(inventory.availableFor("listing-1")).toBe(3);
  });
});

describe("sweepExpired", () => {
  it("releases inventory held by an abandoned session that TTL'd out, without anyone reading that session again", async () => {
    const { service, inventory, advance } = buildService();
    await service.createSession("listing-1", 1);
    expect(inventory.availableFor("listing-1")).toBe(3);

    advance(DEFAULT_TTL_MS + 1_000);
    // Note: no getSession()/completeSession() call on this session — nobody
    // ever "revisits" the abandoned checkout. Only the sweep runs.
    await service.sweepExpired();

    expect(inventory.availableFor("listing-1")).toBe(4);
  });

  it("leaves sessions that are still within their TTL untouched", async () => {
    const { service, inventory } = buildService();
    await service.createSession("listing-1", 1);

    await service.sweepExpired();

    expect(inventory.availableFor("listing-1")).toBe(3);
  });
});

describe("payment failure", () => {
  it("transitions to FAILED and releases inventory when payment is declined", async () => {
    const { service, inventory } = buildService();
    const session = await service.createSession("listing-1", 1);

    await expect(
      service.completeSession(session.id, {
        idempotencyKey: "k",
        expectedPriceCents: session.currentPriceCents,
        simulatePaymentFailure: true,
      }),
    ).rejects.toThrow();

    const { session: resumed } = await service.getSession(session.id);
    expect(resumed.state).toBe("FAILED");
    expect(inventory.availableFor("listing-1")).toBe(4);
  });
});
