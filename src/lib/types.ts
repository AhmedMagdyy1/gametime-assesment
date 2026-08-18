export type SessionState =
  | "ACTIVE"
  | "PENDING_PAYMENT"
  | "COMPLETED"
  | "EXPIRED"
  | "FAILED";

export interface Listing {
  id: string;
  eventName: string;
  venue: string;
  priceCents: number;
  currency: string;
  quantityAvailable: number;
}

export interface CheckoutSession {
  id: string;
  listingId: string;
  quantity: number;
  /** Price locked in at session creation time. */
  priceCentsAtCreation: number;
  /** Live price — diverges from priceCentsAtCreation after a price-change event. */
  currentPriceCents: number;
  priceChangedAt: string | null;
  /** True once the fan has seen the new price on either surface. */
  priceAcknowledged: boolean;
  state: SessionState;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  inventoryHoldId: string | null;
  orderId: string | null;
  failureReason: string | null;
}

export interface Order {
  id: string;
  sessionId: string;
  listingId: string;
  quantity: number;
  priceCents: number;
  createdAt: string;
  idempotencyKey: string;
}

export class SessionNotFoundError extends Error {
  constructor(sessionId: string) {
    super(`Session not found: ${sessionId}`);
    this.name = "SessionNotFoundError";
  }
}

export class SessionNotActiveError extends Error {
  constructor(
    public readonly state: SessionState,
    message = `Session is not in a completable state (current state: ${state})`,
  ) {
    super(message);
    this.name = "SessionNotActiveError";
  }
}

export class PriceChangedError extends Error {
  constructor(
    public readonly oldPriceCents: number,
    public readonly newPriceCents: number,
  ) {
    super(
      `Price changed from ${oldPriceCents} to ${newPriceCents}; re-confirmation required`,
    );
    this.name = "PriceChangedError";
  }
}

export class ListingNotFoundError extends Error {
  constructor(listingId: string) {
    super(`Listing not found: ${listingId}`);
    this.name = "ListingNotFoundError";
  }
}

export class InsufficientInventoryError extends Error {
  constructor(listingId: string) {
    super(`No inventory available for listing: ${listingId}`);
    this.name = "InsufficientInventoryError";
  }
}

export class PaymentFailedError extends Error {
  constructor(public readonly sessionId: string) {
    super(`Payment declined for session: ${sessionId}`);
    this.name = "PaymentFailedError";
  }
}
