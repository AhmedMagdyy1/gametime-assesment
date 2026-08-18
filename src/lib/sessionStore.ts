import type { CheckoutSession } from "./types";

/**
 * Pure data access — no TTL evaluation, no state-transition rules.
 * Those live in checkoutSession.ts, which is the only caller.
 */
export interface SessionStore {
  get(id: string): CheckoutSession | undefined;
  save(session: CheckoutSession): void;
  all(): CheckoutSession[];
}

export class InMemorySessionStore implements SessionStore {
  private sessions = new Map<string, CheckoutSession>();

  get(id: string): CheckoutSession | undefined {
    return this.sessions.get(id);
  }

  save(session: CheckoutSession): void {
    this.sessions.set(session.id, session);
  }

  all(): CheckoutSession[] {
    return [...this.sessions.values()];
  }
}
