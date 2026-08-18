import { NextResponse } from "next/server";
import { checkoutSessionService } from "@/lib/store";
import { getListing } from "@/lib/listings";
import { toErrorResponse } from "@/lib/apiErrors";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  try {
    const { session, valid } = await checkoutSessionService.getSession(id);
    const listing = getListing(session.listingId) ?? null;
    return NextResponse.json({ session, valid, listing });
  } catch (error) {
    return toErrorResponse(error);
  }
}
