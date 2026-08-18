"use client";

import { useEffect } from "react";
import Link from "next/link";
import type { CheckoutSession, Listing } from "@/lib/types";
import { formatPriceCents, formatRelativeExpiry } from "@/lib/format";
import { useCheckoutSession } from "../useCheckoutSession";

interface CheckoutClientProps {
  sessionId: string;
  initialSession: CheckoutSession;
  initialValid: boolean;
  listing: Listing;
}

export function CheckoutClient({
  sessionId,
  initialSession,
  initialValid,
  listing,
}: CheckoutClientProps) {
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

  const mobileUrl = `/m/checkout/${sessionId}`;

  return (
    <div className="card">
      <Link href="/" className="back-link">
        <span aria-hidden="true">&larr;</span>
        <span>Back to events</span>
      </Link>

      <div className="hydration-badge">
        {hydrated ? "Interactive (hydrated)" : "Static (pre-hydration)"}
      </div>

      <h1>{listing.eventName}</h1>
      <p className="venue">{listing.venue}</p>

      <dl className="summary">
        <div>
          <dt>Session</dt>
          <dd className="mono">{sessionId}</dd>
        </div>
        <div>
          <dt>State</dt>
          <dd>
            <span className={`badge badge-${session.state.toLowerCase()}`}>
              {session.state}
            </span>
          </dd>
        </div>
        <div>
          <dt>Quantity</dt>
          <dd>{session.quantity}</dd>
        </div>
        <div>
          <dt>Price</dt>
          <dd>
            {priceChanged ? (
              <>
                <span className="price-old">
                  {formatPriceCents(session.priceCentsAtCreation, listing.currency)}
                </span>{" "}
                <span className="price-new">
                  {formatPriceCents(session.currentPriceCents, listing.currency)}
                </span>
              </>
            ) : (
              <span>{formatPriceCents(session.currentPriceCents, listing.currency)}</span>
            )}
          </dd>
        </div>
        {(session.state === "ACTIVE" || session.state === "PENDING_PAYMENT") && (
          <div>
            <dt>Expires</dt>
            <dd>{formatRelativeExpiry(session.expiresAt)}</dd>
          </div>
        )}
      </dl>

      {needsPriceReconfirm && (
        <div className="banner banner-warning">
          <p>
            The price changed while you were away:{" "}
            <span className="price-old">
              {formatPriceCents(session.priceCentsAtCreation, listing.currency)}
            </span>{" "}
            &rarr;{" "}
            <span className="price-new">
              {formatPriceCents(session.currentPriceCents, listing.currency)}
            </span>
          </p>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!hydrated}
            onClick={acknowledgePrice}
          >
            I see the new price — continue
          </button>
        </div>
      )}

      {session.state === "EXPIRED" && (
        <div className="banner banner-error">
          <p>This session expired. Inventory has been released.</p>
          <Link href="/" className="btn btn-secondary">
            Start a new checkout
          </Link>
        </div>
      )}

      {session.state === "FAILED" && (
        <div className="banner banner-error">
          <p>Payment failed{session.failureReason ? `: ${session.failureReason}` : ""}.</p>
          <Link href="/" className="btn btn-secondary">
            Start a new checkout
          </Link>
        </div>
      )}

      {session.state === "COMPLETED" && (
        <div className="banner banner-success">
          <p>Order confirmed.</p>
          {(order?.id ?? session.orderId) && (
            <p className="mono">Order ID: {order?.id ?? session.orderId}</p>
          )}
        </div>
      )}

      {errorMessage && <p className="error-text">{errorMessage}</p>}

      <div className="actions">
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
          {refreshing ? "Checking…" : "Check for updates"}
        </button>
      </div>

      <p className="deep-link">
        Resuming on your phone? Open{" "}
        <Link href={mobileUrl}>{mobileUrl}</Link> — same session, same state.
      </p>
    </div>
  );
}
