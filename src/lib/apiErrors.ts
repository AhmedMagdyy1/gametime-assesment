import { NextResponse } from "next/server";
import {
  SessionNotFoundError,
  SessionNotActiveError,
  PriceChangedError,
  PaymentFailedError,
  ListingNotFoundError,
  InsufficientInventoryError,
} from "./types";

export function toErrorResponse(error: unknown): NextResponse {
  if (error instanceof SessionNotFoundError || error instanceof ListingNotFoundError) {
    return NextResponse.json({ error: error.message }, { status: 404 });
  }

  if (error instanceof SessionNotActiveError) {
    const status = error.state === "EXPIRED" ? 410 : 409;
    return NextResponse.json(
      { error: error.message, state: error.state },
      { status },
    );
  }

  if (error instanceof PriceChangedError) {
    return NextResponse.json(
      {
        error: "PRICE_CHANGED",
        message: error.message,
        oldPriceCents: error.oldPriceCents,
        newPriceCents: error.newPriceCents,
      },
      { status: 409 },
    );
  }

  if (error instanceof PaymentFailedError) {
    return NextResponse.json({ error: error.message }, { status: 402 });
  }

  if (error instanceof InsufficientInventoryError) {
    return NextResponse.json({ error: error.message }, { status: 409 });
  }

  console.error(error);
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}
