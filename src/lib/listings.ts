import type { Listing } from "./types";

const listings: Listing[] = [
  {
    id: "listing-1",
    eventName: "Bad Bunny — World Tour",
    venue: "Chase Center, San Francisco",
    priceCents: 18_900,
    currency: "USD",
    quantityAvailable: 4,
  },
  {
    id: "listing-2",
    eventName: "Lakers vs. Warriors",
    venue: "Crypto.com Arena, Los Angeles",
    priceCents: 24_500,
    currency: "USD",
    quantityAvailable: 2,
  },
  {
    id: "listing-3",
    eventName: "Hamilton",
    venue: "Richard Rodgers Theatre, New York",
    priceCents: 32_000,
    currency: "USD",
    quantityAvailable: 0,
  },
];

export function getListing(listingId: string): Listing | undefined {
  return listings.find((listing) => listing.id === listingId);
}

export function listAllListings(): Listing[] {
  return [...listings];
}
