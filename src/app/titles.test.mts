import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

// DIO-112: every tab title carries the same brand. Read as source text, since
// Node's type stripping can't load .tsx.
const PAGES = [
  "layout.tsx",
  "not-found.tsx",
  "termos/page.tsx",
  "privacidade/page.tsx",
  "reembolsos/page.tsx",
];

for (const file of PAGES) {
  test(`${file} titles the tab "Formatador de Relatórios"`, async () => {
    const source = await readFile(new URL(file, import.meta.url), "utf8");
    const title = /\btitle: "([^"]*)"/.exec(source)?.[1] ?? "";
    assert.match(title, /(^|— )Formatador de Relatórios$/);
    assert.doesNotMatch(title, /Lauda/i);
  });
}
