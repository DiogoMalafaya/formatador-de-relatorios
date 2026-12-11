import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { applyFormatting } from "./apply.ts";
import { HOUSE_RULE_SET_ID } from "./ruleSet.ts";
import {
  buildDocx,
  heading,
  imageParagraph,
  longParagraphs,
  paragraph,
  simpleTable,
} from "./testFixtures.ts";
import { barChartXml, withCharts } from "./charts/testFixtures.ts";

describe("applyFormatting", () => {
  test("a clean document produces no warnings", async () => {
    const buffer = await buildDocx([heading(1, "Formação"), paragraph("Texto simples, sem problemas.")]);
    const result = await applyFormatting(buffer, { ruleSetId: HOUSE_RULE_SET_ID });
    assert.deepEqual(result.warnings, []);
    assert.match(result.html, /<h1>Formação<\/h1>/);
  });

  test("removes an embedded image where the norms forbid images (MFR), with a warning (DIO-49)", async () => {
    const buffer = await buildDocx([paragraph("Antes."), imageParagraph(), imageParagraph(), paragraph("Depois.")]);
    const result = await applyFormatting(buffer, { ruleSetId: "mfr" });
    assert.deepEqual(
      result.warnings.filter((w) => w.code === "image-omitted").map((w) => w.messagePt.slice(0, 22)),
      ["Removemos a 1.ª imagem", "Removemos a 2.ª imagem"],
    );
    assert.doesNotMatch(result.html, /<img/);
    assert.doesNotMatch(result.html, /omitted-image/, "no placeholder outside the preview");
    assert.match(result.html, /<p>Antes\.<\/p>\s*<p>Depois\.<\/p>/, "the emptied paragraphs go too");
  });

  test("the preview marks where each forbidden image was", async () => {
    const buffer = await buildDocx([imageParagraph()]);
    const result = await applyFormatting(buffer, { ruleSetId: "mfr", imagePlaceholders: true });
    assert.doesNotMatch(result.html, /<img/);
    assert.match(result.html, /<span class="omitted-image"[^>]*>Imagem removida/);
  });

  test("keeps images where the profile allows them, with an anchor", async () => {
    const buffer = await buildDocx([imageParagraph()]);
    const result = await applyFormatting(buffer, { ruleSetId: HOUSE_RULE_SET_ID });
    assert.match(result.html, /<p class="figure"><img [^>]*id="doc-img-0"/);
  });

  test("warns on a table where the norms restrict tables to activity schematization (MFR)", async () => {
    const buffer = await buildDocx([simpleTable([["Ano", "Rotação"]])]);
    const result = await applyFormatting(buffer, { ruleSetId: "mfr" });
    assert.ok(result.warnings.some((w) => w.code === "table-present"));
  });

  test("warns when the estimated page count reaches MFR's 100-page limit", async () => {
    const buffer = await buildDocx(longParagraphs(110, 400));
    const result = await applyFormatting(buffer, { ruleSetId: "mfr" });
    assert.ok(result.warnings.some((w) => w.code === "page-limit-possibly-exceeded"));
  });

  test("an unknown rule set id falls back to the house standard rather than throwing", async () => {
    const buffer = await buildDocx([paragraph("Texto.")]);
    const result = await applyFormatting(buffer, { ruleSetId: "unknown-specialty" });
    assert.match(result.css, /margin: 2\.5cm/);
  });

  test("css reflects the requested font/title choices", async () => {
    const buffer = await buildDocx([paragraph("Texto.")]);
    const result = await applyFormatting(buffer, {
      ruleSetId: HOUSE_RULE_SET_ID,
      fontFamily: "Arial",
      titleSizePt: 12,
    });
    assert.match(result.css, /font-family: "Arimo", sans-serif/);
  });

  test("the same document is checked against whichever profile applies — no code change", async () => {
    const buffer = await buildDocx([imageParagraph(), simpleTable([["Ano", "Rotação"]])]);
    const house = await applyFormatting(buffer, { ruleSetId: HOUSE_RULE_SET_ID });
    const mfr = await applyFormatting(buffer, { ruleSetId: "mfr" });
    // The fixture image is 1px placed at 10px: soft wherever it's kept.
    assert.deepEqual(house.warnings.map((w) => w.code), ["image-low-resolution"]);
    assert.deepEqual(mfr.warnings.map((w) => w.code).sort(), ["image-omitted", "table-present"]);
  });

  test("Pediatria's profile sets Verdana 10 and its own margins", async () => {
    const buffer = await buildDocx([paragraph("Texto.")]);
    const result = await applyFormatting(buffer, { ruleSetId: "pediatria" });
    assert.match(result.css, /margin: 2\.5cm 3cm 2\.5cm 3cm/);
    assert.match(result.css, /font-family: "DejaVu LGC Sans", sans-serif/);
    assert.match(result.css, /font-size: 10pt/);
  });

  describe("Word charts (DIO-102)", () => {
    const buildDocxSource = () => buildDocx([paragraph("[[CHART:a]]Antes."), paragraph("Figura 3: Consultas"), paragraph("Depois.")]);
    const chartDocx = async () =>
      withCharts(await buildDocxSource(), {
        a: { kind: "anchor", chartXml: barChartXml({ categories: ["Jan", "Fev"], series: [{ name: "Total", values: [3, 4] }] }) },
      });

    test("a chart is kept as a numbered figure where images are allowed", async () => {
      const result = await applyFormatting(await chartDocx(), { ruleSetId: HOUSE_RULE_SET_ID });
      assert.match(result.html, /<p class="figure"><img alt="Gráfico" src="data:image\/svg\+xml;base64,[^"]+" id="doc-img-0"/);
      assert.match(result.html, /<p id="figure-caption-1" class="figure-caption"><span class="figure-caption-label">Figura 1\.<\/span> Consultas<\/p>/);
      assert.ok(!result.warnings.some((w) => w.code === "image-low-resolution"), "a drawn chart is never low resolution");
    });

    test("a chart is omitted and warned about like an image where the norms forbid images (MFR)", async () => {
      const result = await applyFormatting(await chartDocx(), { ruleSetId: "mfr" });
      assert.doesNotMatch(result.html, /<img/);
      assert.deepEqual(
        result.warnings.filter((w) => w.code === "image-omitted").map((w) => w.messagePt.slice(0, 22)),
        ["Removemos a 1.ª imagem"],
      );
      const preview = await applyFormatting(await chartDocx(), { ruleSetId: "mfr", imagePlaceholders: true });
      assert.match(preview.html, /<span class="omitted-image"[^>]*>Imagem removida/);
    });
  });
});
