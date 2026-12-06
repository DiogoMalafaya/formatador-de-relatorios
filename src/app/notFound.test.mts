import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("./not-found.tsx", import.meta.url), "utf8");

test("404 page is in Portuguese and uses the shell with the home link", () => {
  assert.match(src, /Página não encontrada/);
  assert.match(src, /LegalPageLayout/);
  assert.doesNotMatch(src, /could not be found/i);
});
