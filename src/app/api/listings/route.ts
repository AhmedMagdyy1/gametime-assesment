import { NextResponse } from "next/server";
import { listAllListings } from "@/lib/listings";
import { checkoutSessionService, getLiveAvailability } from "@/lib/store";

export async function GET() {
  // Reconcile any abandoned sessions that TTL'd out before reporting
  // availability — otherwise a hold from a checkout nobody ever revisits
  // stays stuck until someone happens to reopen that specific session.
  await checkoutSessionService.sweepExpired();

  const listings = listAllListings().map((listing) => ({
    ...listing,
    quantityAvailable: getLiveAvailability(listing.id),
  }));
  return NextResponse.json({ listings });
}
