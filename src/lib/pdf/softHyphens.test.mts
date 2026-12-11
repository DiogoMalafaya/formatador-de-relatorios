import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { renderPdf } from "./render.ts";
import { renderPaginatedPdf } from "./renderPaginated.ts";
import { formatParsedDocument } from "../formatting/apply.ts";
import { HOUSE_RULE_SET_ID } from "../formatting/ruleSet.ts";

/**
 * DIO-87: the body is hyphenated with soft hyphens (typography.ts). Chromium
 * kept every one of them in the PDF text layer, even inside words that did
 * not break, so Find and copy failed on "formação". Launches a real local
 * Chrome.
 */

const SOFT_HYPHEN = "­";

// Long, lower-case Portuguese prose: plenty of words the pt patterns split,
// and enough of them that some do break at a line end.
const PROSE =
  "durante a formação participei em atividades assistenciais e formativas, com doentes fictícios, " +
  "consultas programadas, reuniões multidisciplinares, apresentações científicas e investigação clínica ";

async function documentWith(paragraphs: number) {
  const html = Array.from({ length: paragraphs }, () => `<p>${PROSE.repeat(3)}</p>`).join("\n");
  return formatParsedDocument(
    { html, imageCount: 0, images: [], tableCount: 0, headingCounts: { h1: 0, h2: 0, h3: 0 }, wordCount: 100, unsupportedStructures: [] },
    { ruleSetId: HOUSE_RULE_SET_ID },
  );
}

/** Every page's text, as a PDF viewer's Find and copy see it. */
async function pageTexts(pdf: Buffer): Promise<string[]> {
  const loaded = await getDocument({ data: new Uint8Array(pdf) }).promise;
  const texts: string[] = [];
  for (let number = 1; number <= loaded.numPages; number += 1) {
    const content = await (await loaded.getPage(number)).getTextContent();
    texts.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" "));
  }
  return texts;
}

function assertSearchable(texts: string[]) {
  const all = texts.join(" ");
  assert.ok(all.includes("formação"), "an unbroken «formação» is found");
  assert.ok(all.includes("fictícios"), "an unbroken «fictícios» is found");
  // Words carry no soft hyphen inside them; one may only remain at a line end.
  const inside = all.match(new RegExp(`\\p{L}${SOFT_HYPHEN}\\p{L}`, "gu")) ?? [];
  assert.deepEqual(inside, [], "no soft hyphen inside an unbroken word");
  // Hyphenation itself is kept: words still break at line ends, with a drawn hyphen.
  assert.ok(all.includes("‐"), "at least one word is hyphenated at a line end");
}

describe("soft hyphens leave the PDF text layer searchable (DIO-87)", () => {
  test("the document is hyphenated before it is printed", async () => {
    const document = await documentWith(1);
    assert.ok(document.html.includes(SOFT_HYPHEN), "typography.ts inserted soft hyphens");
  });

  test("single-file render", async () => {
    const pdf = await renderPdf(await documentWith(6), { candidateName: "Maria Silva" });
    assertSearchable(await pageTexts(pdf));
  });

  test("paginated (multi-file) render", async () => {
    const { pdf } = await renderPaginatedPdf(await documentWith(6), { candidateName: "Maria Silva", headings: [] });
    assertSearchable(await pageTexts(pdf));
  });
});
