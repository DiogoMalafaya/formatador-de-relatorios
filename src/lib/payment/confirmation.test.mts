import assert from "node:assert/strict";
import { test } from "node:test";
import { interpretStatusPoll, POLL_TIMEOUT_MS } from "./confirmation.ts";

test("only a paid record reads as success", () => {
  assert.deepEqual(interpretStatusPoll(true, { ok: true, paid: true }, 0), { kind: "ready" });
  assert.deepEqual(interpretStatusPoll(true, { ok: true, paid: false }, 0), { kind: "polling" });
});

test("a slow webhook is delayed, not an error", () => {
  const body = { ok: true, paid: false } as const;
  assert.deepEqual(interpretStatusPoll(true, body, POLL_TIMEOUT_MS + 1), { kind: "delayed" });
});

test("a failed status check carries the server's message, or a default", () => {
  assert.deepEqual(interpretStatusPoll(false, { ok: false, errorMessagePt: "Expirou." }, 0), {
    kind: "error",
    message: "Expirou.",
  });
  assert.equal(interpretStatusPoll(false, null, 0).kind, "error");
});
