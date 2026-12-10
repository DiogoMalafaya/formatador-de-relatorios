import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { renderPdf } from "./render.ts";
import { applyFormatting } from "../formatting/apply.ts";
import { buildDocx, heading, paragraph } from "../formatting/testFixtures.ts";
import { getRuleSet, HOUSE_RULE_SET_ID } from "../formatting/ruleSet.ts";
import { buildCorpusCase } from "../quality/goldenCorpus.ts";
import { renderCorpusCase } from "../quality/renderCorpus.ts";

/**
 * Regression test for DIO-88: the body text block sits exactly on the
 * profile's margins. Chromium's default 8px body margin once pushed it
 * 6 pt (0.21 cm) further in on every side, so a 2.5 cm margin measured
 * 2.72 cm while the stamped footer stood at 2.50 cm.
 *
 * Reads the rendered PDF with pdf.js: the leftmost x of every body line and
 * the right edge of justified lines must land on the margin within 1 pt.
 * Launches a real local Chrome, like the other `src/lib/pdf` suites.
 */

const POINTS_PER_CM = 72 / 2.54;
const A4_WIDTH_PT = 595.28;

/** "± a small typographic tolerance, e.g. 1 pt" (the ticket's acceptance). */
const TOLERANCE_PT = 1;

/** Margin band holding the stamped footer and running header (2 cm). */
const FURNITURE_BAND_PT = 56;

/** Invented prose, long enough to wrap several times. */
const PROSE =
  "Durante o internato participei de forma ativa na atividade assistencial do serviço, " +
  "acompanhando doentes internados e em ambulatório, com especial interesse na reabilitação " +
  "neurológica e musculoesquelética. Colaborei na elaboração de planos terapêuticos " +
  "individualizados, na articulação com as equipas de enfermagem, fisioterapia e terapia " +
  "ocupacional, e no planeamento da alta em estreita colaboração com os cuidados de saúde " +
  "primários, consolidando competências de comunicação, organização e trabalho em equipa.";

interface Edges {
  left: number;
  right: number;
}

/** Leftmost and rightmost x of the text block's glyphs, per page (pages from 1). */
async function textBlockEdges(pdf: Uint8Array, pages?: (pageNumber: number) => boolean): Promise<Edges> {
  const loadingTask = getDocument({ data: new Uint8Array(pdf), disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  const doc = await loadingTask.promise;
  const edges: Edges = { left: Infinity, right: -Infinity };
  try {
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      if (pages && !pages(pageNumber)) continue;
      const page = await doc.getPage(pageNumber);
      const [, , , height] = page.view;
      for (const item of (await page.getTextContent()).items) {
        if (!("str" in item) || item.str.trim().length === 0) continue;
        const y = item.transform[5];
        if (y < FURNITURE_BAND_PT || y > height - FURNITURE_BAND_PT) continue;
        const x = item.transform[4];
        edges.left = Math.min(edges.left, x);
        edges.right = Math.max(edges.right, x + item.width);
      }
    }
  } finally {
    await loadingTask.destroy();
  }
  return edges;
}

function assertOnMargins(edges: Edges, ruleSetId: string): void {
  const { margins } = getRuleSet(ruleSetId);
  const left = margins.leftCm * POINTS_PER_CM;
  const right = A4_WIDTH_PT - margins.rightCm * POINTS_PER_CM;
  assert.ok(
    Math.abs(edges.left - left) <= TOLERANCE_PT,
    `text starts at ${edges.left.toFixed(1)} pt (${(edges.left / POINTS_PER_CM).toFixed(2)} cm), margin is ${left.toFixed(1)} pt`,
  );
  assert.ok(
    Math.abs(edges.right - right) <= TOLERANCE_PT,
    `text ends at ${edges.right.toFixed(1)} pt, margin is ${right.toFixed(1)} pt`,
  );
}

describe("the text block sits on the profile's margins (DIO-88)", () => {
  for (const ruleSetId of [HOUSE_RULE_SET_ID, "mfr", "pediatria"]) {
    test(`${ruleSetId}: body text starts and ends on the left and right margins`, async () => {
      const buffer = await buildDocx([heading(1, "Resumo"), paragraph(PROSE), paragraph(PROSE)]);
      const formatted = await applyFormatting(buffer, { ruleSetId });
      const pdf = await renderPdf(formatted, { candidateName: "Maria Silva" });
      assertOnMargins(await textBlockEdges(pdf), ruleSetId);
    });
  }

  // The multi-file path a paid CV takes (cover, two passes, stamped footers).
  test("golden corpus, house standard: body pages share the footer's margin", async () => {
    const corpusCase = await buildCorpusCase("ortopedia");
    const { result } = await renderCorpusCase(corpusCase);
    // Skip the cover, whose layout is its own.
    assertOnMargins(await textBlockEdges(result.pdf, (pageNumber) => pageNumber > 1), HOUSE_RULE_SET_ID);
  });
});
