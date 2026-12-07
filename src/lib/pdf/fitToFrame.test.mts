import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { renderPdf } from "./render.ts";
import { renderPaginatedPdf } from "./renderPaginated.ts";
import { formatParsedDocument } from "../formatting/apply.ts";
import { HOUSE_RULE_SET_ID } from "../formatting/ruleSet.ts";

/**
 * The DIO-90 gate: content wider than the frame makes Chromium shrink every
 * page, which only shows in the printed PDF's type sizes. Launches a real
 * local Chrome.
 */

const MARKER = "Controlo";
// No slashes or hyphens past the host: Chromium would wrap there by itself.
const LONG_URL = `https://example.org/?id=${"a1b2c3d4".repeat(20)}`;

const row = (tag: "td" | "th", cells: string[]) =>
  `<tr>${cells.map((cell) => `<${tag}><p>${cell}</p></${tag}>`).join("")}</tr>`;
const table = (columns: number, word: string) =>
  `<table>${[
    row("th", Array.from({ length: columns }, () => word)),
    row("td", Array.from({ length: columns }, () => "12")),
    row("td", Array.from({ length: columns }, () => "34")),
  ].join("")}</table>`;

const OVERFLOWING: Readonly<Record<string, string>> = {
  "a long link in running text": `<p>Disponível em <a href="${LONG_URL}">${LONG_URL}</a></p>`,
  "a long unlinked word": `<p>${"x".repeat(200)}</p>`,
  "a long link in a table cell": `<table>${row("td", ["Fonte", `<a href="${LONG_URL}">${LONG_URL}</a>`])}</table>`,
  "a 12-column table": table(12, "Cirurgia"),
  "a table that only fits by breaking words": table(14, "Colecistectomias"),
};

async function documentWith(block: string) {
  const html = `<p>${MARKER}</p>\n${block}`;
  return formatParsedDocument(
    { html, imageCount: 0, images: [], tableCount: 1, headingCounts: { h1: 0, h2: 0, h3: 0 }, wordCount: 10, unsupportedStructures: [] },
    { ruleSetId: HOUSE_RULE_SET_ID },
  );
}

/** Printed size, in points, of the control paragraph. */
async function controlSizePt(pdf: Buffer): Promise<number> {
  const loaded = await getDocument({ data: new Uint8Array(pdf) }).promise;
  const content = await (await loaded.getPage(1)).getTextContent();
  const item = content.items.find((entry) => "str" in entry && entry.str.includes(MARKER));
  assert.ok(item && "transform" in item, "the control paragraph is on page 1");
  return Math.hypot(item.transform[2], item.transform[3]);
}

describe("nothing wider than the frame shrinks the document (DIO-90)", () => {
  for (const [name, block] of Object.entries(OVERFLOWING)) {
    test(`${name} leaves body text at the profile's size`, async () => {
      const document = await documentWith(block);

      const pdf = await renderPdf(document, { candidateName: "Maria Silva" });

      const size = await controlSizePt(pdf);
      assert.ok(Math.abs(size - document.ruleSet.font.sizePt) < 0.1, `printed at ${size}pt`);
    });
  }

  test("the paginated (multi-file) render is protected too", async () => {
    const document = await documentWith(Object.values(OVERFLOWING).join("\n"));

    const { pdf } = await renderPaginatedPdf(document, { candidateName: "Maria Silva", headings: [] });

    const size = await controlSizePt(pdf);
    assert.ok(Math.abs(size - document.ruleSet.font.sizePt) < 0.1, `printed at ${size}pt`);
  });
});
