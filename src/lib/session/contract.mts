import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { generateSessionId } from "./token.ts";
import type { SessionRecord, SessionStore } from "./types.ts";

const HOUR = 60 * 60 * 1000;

function makeRecord(overrides: Partial<SessionRecord> = {}): SessionRecord {
  const now = Date.now();
  return {
    id: generateSessionId(),
    createdAt: now,
    expiresAt: now + 24 * HOUR,
    payment: { status: "unpaid" },
    ...overrides,
  };
}

/**
 * Contract every `SessionStore` implementation must satisfy — run against both
 * `InMemorySessionStore` (store.test.mts) and `FirestoreSessionStore`
 * (firestore-store.test.mts) so a Firestore-specific bug (Timestamp
 * conversion, undefined-field stripping) can't silently diverge from the
 * in-memory reference behaviour DIO-7 established.
 *
 * Deliberately avoids the in-memory store's `.size` test helper — it is
 * documented as "not part of the SessionStore contract" and Firestore has no
 * equivalent. Where the original suite used it to observe an internal
 * deletion, this asks the same question through the public interface instead
 * (a second read, or a follow-up `purgeExpired()`).
 */
export function defineSessionStoreContract(
  storeName: string,
  makeStore: () => SessionStore | Promise<SessionStore>,
) {
  describe(storeName, () => {
    let store: SessionStore;

    beforeEach(async () => {
      store = await makeStore();
    });

    test("round-trips a record", async () => {
      const record = makeRecord();
      await store.create(record);
      assert.deepEqual(await store.get(record.id), record);
    });

    test("returns null for an unknown id", async () => {
      assert.equal(await store.get(generateSessionId()), null);
    });

    // --- DIO-40: multi-file source list is part of the record shape ---

    test("round-trips a multi-file record (sources + masterIndex)", async () => {
      const record = makeRecord({
        sources: [
          { index: 2, storageKey: "s/source/2.docx", originalFilename: "capítulo-1.docx", sizeBytes: 30 },
          { index: 0, storageKey: "s/source/0.docx", originalFilename: "principal.docx", sizeBytes: 10 },
          { index: 1, storageKey: "s/source/1.docx", originalFilename: "capítulo-2.docx", sizeBytes: 20 },
        ],
        masterIndex: 0,
      });
      await store.create(record);

      // Array order is the chapter order and must survive persistence
      // exactly — Firestore array-of-map conversion included.
      assert.deepEqual(await store.get(record.id), record);
    });

    test("updating the source order persists it", async () => {
      const chapterA = { index: 0, storageKey: "s/source/0.docx", originalFilename: "a.docx", sizeBytes: 1 };
      const chapterB = { index: 1, storageKey: "s/source/1.docx", originalFilename: "b.docx", sizeBytes: 2 };
      const record = makeRecord({ sources: [chapterA, chapterB], masterIndex: 0 });
      await store.create(record);

      await store.update(record.id, { sources: [chapterB, chapterA], masterIndex: 1 });

      const fetched = await store.get(record.id);
      assert.deepEqual(fetched?.sources, [chapterB, chapterA]);
      assert.equal(fetched?.masterIndex, 1);
    });

    // --- AC: "A valid token for session A cannot retrieve session B's files." ---

    test("sessions are isolated from one another", async () => {
      const a = makeRecord({ upload: { storageKey: "a/cv.docx", originalFilename: "a.docx", sizeBytes: 1 } });
      const b = makeRecord({ upload: { storageKey: "b/cv.docx", originalFilename: "b.docx", sizeBytes: 2 } });
      await store.create(a);
      await store.create(b);

      assert.equal((await store.get(a.id))?.upload?.storageKey, "a/cv.docx");
      assert.equal((await store.get(b.id))?.upload?.storageKey, "b/cv.docx");
    });

    test("stored records are isolated, so a caller cannot mutate them in place", async () => {
      const record = makeRecord();
      await store.create(record);

      const fetched = (await store.get(record.id))!;
      fetched.payment.status = "paid";

      // Payment state must only ever advance through the webhook path (DIO-15).
      assert.equal((await store.get(record.id))?.payment.status, "unpaid");
    });

    describe("update", () => {
      test("applies a partial patch", async () => {
        const record = makeRecord();
        await store.create(record);

        const updated = await store.update(record.id, { specialtyId: "mfr" });
        assert.equal(updated?.specialtyId, "mfr");
        assert.equal(updated?.payment.status, "unpaid");
      });

      test("returns null for an unknown id", async () => {
        assert.equal(await store.update(generateSessionId(), { coverId: "x" }), null);
      });

      test("round-trips wizard progress (DIO-37)", async () => {
        const record = makeRecord();
        await store.create(record);

        const updated = await store.update(record.id, { setupStep: 3 });
        assert.equal(updated?.setupStep, 3);
        assert.equal((await store.get(record.id))?.setupStep, 3);
      });

      test("concurrent updates to different fields both survive (DIO-100)", async () => {
        const record = makeRecord({ coverId: "classica", setupStep: 3 });
        await store.create(record);

        // Picking a cover and clicking Continuar fire two requests at once:
        // the cover save and the wizard step save. A read-then-overwrite
        // update let the step save write back the old cover.
        await Promise.all([
          store.update(record.id, { coverId: "moderna" }),
          store.update(record.id, { setupStep: 4 }),
        ]);

        const stored = await store.get(record.id);
        assert.equal(stored?.coverId, "moderna");
        assert.equal(stored?.setupStep, 4);
      });

      test("many concurrent updates all land", async () => {
        const record = makeRecord();
        await store.create(record);

        await Promise.all([
          store.update(record.id, { coverId: "moderna" }),
          store.update(record.id, { themeId: "sobria" }),
          store.update(record.id, { specialtyId: "mfr" }),
          store.update(record.id, { setupStep: 4 }),
        ]);

        const stored = await store.get(record.id);
        assert.equal(stored?.coverId, "moderna");
        assert.equal(stored?.themeId, "sobria");
        assert.equal(stored?.specialtyId, "mfr");
        assert.equal(stored?.setupStep, 4);
      });

      test("cannot extend expiry", async () => {
        const record = makeRecord();
        await store.create(record);

        // A caller casting past the type would otherwise defeat the retention
        // guarantee that PRD §9 lists as never-cut.
        await store.update(record.id, {
          expiresAt: Date.now() + 365 * 24 * HOUR,
        } as never);

        assert.equal((await store.get(record.id))?.expiresAt, record.expiresAt);
      });

      test("cannot reassign the id or creation time", async () => {
        const record = makeRecord();
        await store.create(record);

        await store.update(record.id, { id: "hijacked", createdAt: 0 } as never);

        assert.equal(await store.get("hijacked"), null);
        assert.equal((await store.get(record.id))?.createdAt, record.createdAt);
      });
    });

    describe("expiry", () => {
      test("an expired session reads as absent", async () => {
        await store.create(makeRecord({ id: "expired", expiresAt: Date.now() - 1 }));
        assert.equal(await store.get("expired"), null);
      });

      test("reading an expired session drops it", async () => {
        await store.create(makeRecord({ id: "expired", expiresAt: Date.now() - 1 }));
        await store.get("expired");

        // The read path should have already deleted it, so a follow-up purge
        // finds nothing left to do.
        assert.equal(await store.purgeExpired(), 0);
      });

      test("purgeExpired removes only expired records", async () => {
        const live = makeRecord();
        await store.create(live);
        await store.create(makeRecord({ id: "expired-1", expiresAt: Date.now() - 1 }));
        await store.create(makeRecord({ id: "expired-2", expiresAt: Date.now() - 5 * HOUR }));

        assert.equal(await store.purgeExpired(), 2);
        assert.equal((await store.get(live.id))?.id, live.id);
        assert.equal(await store.get("expired-1"), null);
        assert.equal(await store.get("expired-2"), null);
      });

      test("a paid session expires on the same clock as an unpaid one", async () => {
        // D5: files are purged regardless of payment status. A paid session that
        // outlived its files would point at objects that no longer exist.
        await store.create(
          makeRecord({
            id: "paid-expired",
            expiresAt: Date.now() - 1,
            payment: { status: "paid", paidAt: Date.now() - HOUR },
          }),
        );
        assert.equal(await store.get("paid-expired"), null);
      });
    });

    test("delete removes a record", async () => {
      const record = makeRecord();
      await store.create(record);
      await store.delete(record.id);
      assert.equal(await store.get(record.id), null);
    });
  });
}
