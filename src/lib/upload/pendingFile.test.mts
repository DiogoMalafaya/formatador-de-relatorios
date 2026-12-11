import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { takePendingFile } from "./pendingFile.ts";

describe("takePendingFile (DIO-98)", () => {
  test("returns the file chosen before hydration", () => {
    const file = { name: "curriculo.docx" };
    assert.equal(takePendingFile({ files: [file] }), file);
  });

  test("returns the first file when several were chosen", () => {
    const first = { name: "a.docx" };
    assert.equal(takePendingFile({ files: [first, { name: "b.docx" }] }), first);
  });

  test("returns null when nothing was chosen yet", () => {
    assert.equal(takePendingFile({ files: [] }), null);
    assert.equal(takePendingFile({ files: null }), null);
  });

  test("returns null before the input exists", () => {
    assert.equal(takePendingFile(null), null);
    assert.equal(takePendingFile(undefined), null);
  });
});
