import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mergeDocuments } from "./merge.ts";
import { outlinesSingleDocument } from "./singleDocument.ts";
import { parseDocxDocument } from "../formatting/parseDocx.ts";
import { buildDocx, heading, paragraph } from "../formatting/testFixtures.ts";
import { assembleMultiFileDocument } from "../rendering/prepareDocument.ts";
import { renderPaginatedPdf } from "../pdf/renderPaginated.ts";

async function source(children: Parameters<typeof buildDocx>[0]) {
  return { id: "only", filename: "CV.docx", document: await parseDocxDocument(await buildDocx(children)) };
}

const SECTIONS = ["Introdução", "Formação", "Atividade clínica", "Conclusão"];
const body = () => SECTIONS.flatMap((title) => [heading(1, title), paragraph("Texto inventado.")]);

describe("single document without an Índice (DIO-86)", () => {
  test("gets a generated Índice and numbered sections", async () => {
    const result = mergeDocuments(await source(body()), []);
    assert.equal(result.passthrough, false);
    assert.deepEqual(
      result.tocEntries.map((entry) => [entry.number, entry.text]),
      SECTIONS.map((title, i) => [`${i + 1}.`, title]),
    );
    assert.match(result.document.html, /class="generated-toc"/);
  });

  test("front-matter sections and a title heading stay unnumbered, before the Índice", async () => {
    for (const title of [heading(1, "Relatório de internato"), paragraph("Nome Inventado")]) {
      const result = mergeDocuments(await source([title, heading(1, "Agradecimentos"), paragraph("Obrigado."), ...body()]), []);
      const html = result.document.html;
      assert.ok(html.indexOf("Obrigado.") < html.indexOf("generated-toc"));
      assert.equal(result.headings.find((h) => h.number === "1.")?.text, "Introdução");
    }
  });

  test("a title above lower-level sections is not numbered as their chapter", async () => {
    const result = mergeDocuments(
      await source([heading(1, "Relatório"), heading(2, "Introdução"), paragraph("a"), heading(2, "Formação"), paragraph("b")]),
      [],
    );
    assert.deepEqual(result.headings.filter((h) => h.number).map((h) => h.number), ["1.", "2."]);
  });

  test("a file with its own table of contents, or with no headings, is left alone", async () => {
    const withToc = await source([heading(1, "Índice"), paragraph("Introdução ...... 3"), ...body()]);
    const withTocParagraph = await source([paragraph("Índice"), ...body()]);
    const plain = await source([paragraph("Só texto.")]);
    for (const input of [withToc, withTocParagraph, plain]) {
      assert.equal(mergeDocuments(input, []).passthrough, true);
    }
    const wordToc = '<p><a href="#_Toc1">Introdução 3</a></p><p><a href="#_Toc2">Formação 4</a></p><h1>Introdução</h1><p>a</p>';
    assert.equal(outlinesSingleDocument(wordToc), false);
  });

  test("the rendered PDF's Índice has a page number for every section", async () => {
    const prepared = assembleMultiFileDocument({ sources: [await source(body())], masterPosition: 0, ruleSetId: "lauda" });
    assert.ok(prepared.merge);
    const { report } = await renderPaginatedPdf(prepared.document, {
      candidateName: prepared.candidateName,
      ...prepared.merge,
    });
    for (const h of prepared.merge.headings) assert.ok(report.headingPages[h.id], `no page for ${h.text}`);
  });
});
