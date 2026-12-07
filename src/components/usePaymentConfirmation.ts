"use client";

import { useEffect, useState } from "react";
import { interpretStatusPoll, POLL_INTERVAL_MS } from "@/lib/payment/confirmation";
import type { PaymentConfirmation, StatusBody } from "@/lib/payment/confirmation";

/**
 * Resolves the redirect-arrives-before-webhook race (DIO-15 acceptance
 * criteria): the browser lands back on `?pagamento=sucesso` (DIO-14) as soon
 * as Stripe redirects, which can beat the webhook that actually marks the
 * session paid. Polls rather than trusting the redirect itself.
 */
export function usePaymentConfirmation(enabled = true): PaymentConfirmation {
  const [status, setStatus] = useState<PaymentConfirmation>({ kind: "polling" });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startedAt = Date.now();

    async function poll() {
      try {
        const response = await fetch("/api/session/status");
        const body = (await response.json().catch(() => null)) as StatusBody | null;
        if (cancelled) return;

        const next = interpretStatusPoll(response.ok, body, Date.now() - startedAt);
        setStatus(next);
        if (next.kind === "polling") {
          timer = setTimeout(() => void poll(), POLL_INTERVAL_MS);
        }
      } catch {
        if (!cancelled) {
          timer = setTimeout(() => void poll(), POLL_INTERVAL_MS);
        }
      }
    }

    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [enabled]);

  return status;
}
