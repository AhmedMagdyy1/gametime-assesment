"use server";

import { redirect } from "next/navigation";
import { getBaseUrl } from "@/lib/apiBaseUrl";

export async function startCheckoutAction(formData: FormData) {
  const listingId = String(formData.get("listingId") ?? "");
  if (!listingId) {
    throw new Error("listingId is required");
  }

  const baseUrl = await getBaseUrl();
  const res = await fetch(`${baseUrl}/api/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ listingId, quantity: 1 }),
    cache: "no-store",
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const message =
      res.status === 409
        ? "That listing just sold out — pick another one."
        : (data.error ?? "Failed to create checkout session");
    redirect(`/?error=${encodeURIComponent(message)}`);
  }

  const { session } = await res.json();
  redirect(`/checkout/${session.id}`);
}
