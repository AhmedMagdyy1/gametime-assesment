import { NextResponse } from "next/server";
import { checkoutSessionService } from "@/lib/store";
import { toErrorResponse } from "@/lib/apiErrors";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const { idempotencyKey, expectedPriceCents, simulatePaymentFailure } = body as {
    idempotencyKey?: string;
    expectedPriceCents?: number;
    simulatePaymentFailure?: boolean;
  };

  if (!idempotencyKey || typeof expectedPriceCents !== "number") {
    return NextResponse.json(
      { error: "idempotencyKey and expectedPriceCents are required" },
      { status: 400 },
    );
  }

  try {
    const order = await checkoutSessionService.completeSession(id, {
      idempotencyKey,
      expectedPriceCents,
      simulatePaymentFailure,
    });
    return NextResponse.json({ order });
  } catch (error) {
    return toErrorResponse(error);
  }
}
