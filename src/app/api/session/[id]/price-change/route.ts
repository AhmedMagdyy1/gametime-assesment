import { NextResponse } from "next/server";
import { checkoutSessionService } from "@/lib/store";
import { toErrorResponse } from "@/lib/apiErrors";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const { newPriceCents } = body as { newPriceCents?: number };

  if (typeof newPriceCents !== "number") {
    return NextResponse.json(
      { error: "newPriceCents is required" },
      { status: 400 },
    );
  }

  try {
    const session = await checkoutSessionService.applyPriceChange(id, newPriceCents);
    return NextResponse.json({ session });
  } catch (error) {
    return toErrorResponse(error);
  }
}
