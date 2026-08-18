import { NextResponse } from "next/server";
import { checkoutSessionService } from "@/lib/store";
import { toErrorResponse } from "@/lib/apiErrors";

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const { listingId, quantity } = body as {
    listingId?: string;
    quantity?: number;
  };

  if (!listingId) {
    return NextResponse.json({ error: "listingId is required" }, { status: 400 });
  }

  try {
    // Reclaim any lapsed holds first so a fan isn't wrongly told "sold out"
    // by inventory an abandoned checkout is still sitting on.
    await checkoutSessionService.sweepExpired();
    const session = await checkoutSessionService.createSession(
      listingId,
      quantity ?? 1,
    );
    return NextResponse.json({ session }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
