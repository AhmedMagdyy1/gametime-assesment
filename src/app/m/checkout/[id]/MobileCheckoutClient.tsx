"use client";

import { useEffect } from "react";
import Link from "next/link";
import type { CheckoutSession, Listing } from "@/lib/types";
import { formatPriceCents, formatRelativeExpiry } from "@/lib/format";
import { useCheckoutSession } from "@/app/checkout/useCheckoutSession";

interface MobileCheckoutClientProps {
  sessionId: string;
  initialSession: CheckoutSession;
  initialValid: boolean;
  listing: Listing;
}

export function MobileCheckoutClient({
  sessionId,
  initialSession,
  initialValid,
  listing,
}: MobileCheckoutClientProps) {
  const {
    session,
    order,
    completing,
    refreshing,
    errorMessage,
    hydrated,
    priceChanged,
    needsPriceReconfirm,
    canComplete,
    markHydrated,
    refresh,
    complete,
    acknowledgePrice,
  } = useCheckoutSession({ sessionId, initialSession, initialValid });

  useEffect(() => {
    markHydrated();
  }, [markHydrated]);

  return (
    <div className="mobile-screen">
      <Link href="/" className="back-link">
        <span aria-hidden="true">&larr;</span>
        <span>Back to events</span>
      </Link>

      <p className="mobile-header">
        Gametime app · {hydrated ? "live" : "loading…"}
      </p>

      {session.state === "ACTIVE" && (
        <p className="mobile-resume-note">
          Picking up where you left off on another device.
        </p>
      )}
      {session.state === "PENDING_PAYMENT" && (
        <p className="mobile-resume-note">Payment in progress…</p>
      )}

      <h1 className="mobile-title">{listing.eventName}</h1>
      <p className="venue">{listing.venue}</p>

      <div className="mobile-price-row">
        {priceChanged ? (
          <>
            <span className="price-old">
              {formatPriceCents(session.priceCentsAtCreation, listing.currency)}
            </span>
            <span className="price-new">
              {formatPriceCents(session.currentPriceCents, listing.currency)}
            </span>
          </>
        ) : (
          <span className="price">{formatPriceCents(session.currentPriceCents, listing.currency)}</span>
        )}
      </div>

      <span className={`badge badge-${session.state.toLowerCase()}`}>{session.state}</span>

      {(session.state === "ACTIVE" || session.state === "PENDING_PAYMENT") && (
        <p className="deep-link">Hold expires in {formatRelativeExpiry(session.expiresAt)}</p>
      )}

      {needsPriceReconfirm && (
        <div className="banner banner-warning">
          <p>Heads up — the price changed since you started.</p>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!hydrated}
            onClick={acknowledgePrice}
          >
            Got it, continue
          </button>
        </div>
      )}

      {session.state === "EXPIRED" && (
        <div className="banner banner-error">
          <p>This checkout expired. Your spot wasn&apos;t held.</p>
          <Link href="/" className="btn btn-secondary">
            Browse events
          </Link>
        </div>
      )}

      {session.state === "FAILED" && (
        <div className="banner banner-error">
          <p>Payment didn&apos;t go through.</p>
          <Link href="/" className="btn btn-secondary">
            Browse events
          </Link>
        </div>
      )}

      {session.state === "COMPLETED" && (
        <div className="banner banner-success">
          <p>You&apos;re in! Tickets confirmed.</p>
          {(order?.id ?? session.orderId) && (
            <p className="mono">Order {order?.id ?? session.orderId}</p>
          )}
        </div>
      )}

      {errorMessage && <p className="error-text">{errorMessage}</p>}

      <div className="actions actions-stacked">
        <button
          type="button"
          className="btn btn-primary"
          disabled={!hydrated || !canComplete}
          onClick={complete}
        >
          {completing ? "Completing…" : "Complete purchase"}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={!hydrated || refreshing}
          onClick={refresh}
        >
          {refreshing ? "Checking…" : "Refresh"}
        </button>
      </div>
    </div>
  );
}
