"use client";

import { useCallback, useRef, useState } from "react";
import type { CheckoutSession, Order } from "@/lib/types";

interface UseCheckoutSessionArgs {
  sessionId: string;
  initialSession: CheckoutSession;
  initialValid: boolean;
}

/**
 * Shared interaction logic for both fan-facing surfaces (web + mobile deep
 * link). Both surfaces read and act on the same session through the same
 * API routes; this hook is the one place that talks to those routes so the
 * two page components stay presentation-only.
 */
export function useCheckoutSession({
  sessionId,
  initialSession,
  initialValid,
}: UseCheckoutSessionArgs) {
  const [session, setSession] = useState(initialSession);
  const [valid, setValid] = useState(initialValid);
  const [priceAcknowledgedLocally, setPriceAcknowledgedLocally] = useState(
    initialSession.priceAcknowledged,
  );
  const [order, setOrder] = useState<Order | null>(null);
  const [completing, setCompleting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // One idempotency key per browser tab / device for this session, generated
  // once client-side so retries from this tab reuse it. A different tab
  // (a second device resuming the same session) will mint its own key —
  // that's the scenario the server-side single-flight + idempotency cache
  // in completeSession() is there to collapse into one order.
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());

  const markHydrated = useCallback(() => setHydrated(true), []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/session/${sessionId}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to refresh session");
      setSession(data.session);
      setValid(data.valid);
      setPriceAcknowledgedLocally(data.session.priceAcknowledged);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to refresh session");
    } finally {
      setRefreshing(false);
    }
  }, [sessionId]);

  const acknowledgePrice = useCallback(() => {
    setPriceAcknowledgedLocally(true);
  }, []);

  const complete = useCallback(async () => {
    setCompleting(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/session/${sessionId}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: idempotencyKeyRef.current,
          expectedPriceCents: session.currentPriceCents,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        if (data.error === "PRICE_CHANGED") {
          setSession((prev) => ({
            ...prev,
            currentPriceCents: data.newPriceCents,
            priceAcknowledged: false,
          }));
          setPriceAcknowledgedLocally(false);
          setErrorMessage("The price changed again — review and re-confirm below.");
          return;
        }
        throw new Error(data.error ?? "Failed to complete checkout");
      }

      setOrder(data.order);
      await refresh();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to complete checkout");
    } finally {
      setCompleting(false);
    }
  }, [sessionId, session.currentPriceCents, refresh]);

  const priceChanged = session.currentPriceCents !== session.priceCentsAtCreation;
  const needsPriceReconfirm = priceChanged && !priceAcknowledgedLocally;
  const canComplete =
    session.state === "ACTIVE" && !needsPriceReconfirm && !completing && valid;

  return {
    session,
    valid,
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
  };
}
