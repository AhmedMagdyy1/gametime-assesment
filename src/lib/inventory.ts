import { randomUUID } from "crypto";
import { InsufficientInventoryError, ListingNotFoundError } from "./types";
import { getListing } from "./listings";

type HoldStatus = "held" | "released" | "committed";

interface Hold {
  id: string;
  listingId: string;
  quantity: number;
  status: HoldStatus;
}

export interface InventoryService {
  /** Reserve quantity against a listing. Throws if not enough is available. */
  hold(listingId: string, quantity: number): Promise<string>;
  /** Return a held quantity to the available pool (session expired/failed). */
  release(holdId: string): Promise<void>;
  /** Permanently consume a held quantity (session completed). */
  commit(holdId: string): Promise<void>;
}

export class InMemoryInventoryService implements InventoryService {
  private available = new Map<string, number>();
  private holds = new Map<string, Hold>();

  async hold(listingId: string, quantity: number): Promise<string> {
    const listing = getListing(listingId);
    if (!listing) {
      throw new ListingNotFoundError(listingId);
    }

    if (!this.available.has(listingId)) {
      this.available.set(listingId, listing.quantityAvailable);
    }

    const remaining = this.available.get(listingId)!;
    if (remaining < quantity) {
      throw new InsufficientInventoryError(listingId);
    }

    this.available.set(listingId, remaining - quantity);

    const id = randomUUID();
    this.holds.set(id, { id, listingId, quantity, status: "held" });
    return id;
  }

  async release(holdId: string): Promise<void> {
    const hold = this.holds.get(holdId);
    if (!hold || hold.status !== "held") return;

    const remaining = this.available.get(hold.listingId) ?? 0;
    this.available.set(hold.listingId, remaining + hold.quantity);
    hold.status = "released";
  }

  async commit(holdId: string): Promise<void> {
    const hold = this.holds.get(holdId);
    if (!hold || hold.status !== "held") return;
    hold.status = "committed";
  }

  /** Test/debug helper: current available count for a listing. */
  availableFor(listingId: string): number {
    const listing = getListing(listingId);
    return this.available.get(listingId) ?? listing?.quantityAvailable ?? 0;
  }
}
