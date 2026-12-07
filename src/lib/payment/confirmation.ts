/**
 * Reading one `/api/session/status` answer (DIO-15, DIO-89). Only a record the
 * webhook marked paid counts as success; the Stripe redirect never does.
 */

export type PaymentConfirmation =
  | { kind: "polling" }
  | { kind: "ready" }
  | { kind: "delayed" }
  | { kind: "error"; message: string };

export type StatusBody =
  | { ok: true; paid: boolean }
  | { ok: false; errorMessagePt?: string };

export const POLL_INTERVAL_MS = 2000;
export const POLL_TIMEOUT_MS = 60000;

export function interpretStatusPoll(
  responseOk: boolean,
  body: StatusBody | null,
  elapsedMs: number,
): PaymentConfirmation {
  if (!responseOk || !body || !body.ok) {
    return {
      kind: "error",
      message:
        (body && !body.ok ? body.errorMessagePt : undefined) ??
        "Não foi possível confirmar o pagamento.",
    };
  }
  if (body.paid) return { kind: "ready" };
  // A slow webhook is "still confirming", never a lost payment.
  return elapsedMs > POLL_TIMEOUT_MS ? { kind: "delayed" } : { kind: "polling" };
}
