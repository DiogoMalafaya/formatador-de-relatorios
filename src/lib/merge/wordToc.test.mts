import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { Bookmark, Document, InternalHyperlink, Packer, Paragraph, TextRun, HeadingLevel } from "docx";
import { mergeDocuments } from "./merge.ts";
import { detectWordToc } from "./wordToc.ts";
import { splitTopLevelBlocks } from "./blocks.ts";
import { parseDocxDocument } from "../formatting/parseDocx.ts";
import { paragraph } from "../formatting/testFixtures.ts";
import { assembleMultiFileDocument } from "../rendering/prepareDocument.ts";
import { renderPaginatedPdf } from "../pdf/renderPaginated.ts";

const tocLine = (level: number, anchor: string, title: string, page: number) =>
  new Paragraph({
    style: `TOC${level}`,
    children: [new InternalHyperlink({ anchor, children: [new TextRun(`${title}\t${page}`)] })],
  });

const target = (anchor: string, text: string, heading?: (typeof HeadingLevel)[keyof typeof HeadingLevel]) =>
  new Paragraph({
    ...(heading ? { heading } : {}),
    children: [new Bookmark({ id: anchor, children: [new TextRun(text)] })],
  });

/** Invented content; the shape of a real CV whose Word TOC went stale. */
async function wordTocSource() {
  const doc = new Document({
    styles: {
      paragraphStyles: [1, 2, 3].map((level) => ({ id: `TOC${level}`, name: `toc ${level}` })),
    },
    sections: [
      {
        children: [
          paragraph("Curriculum Vitae"),
          paragraph("Nome Inventado"),
          paragraph("Índice"),
          tocLine(1, "_Toc1", "Percurso", 41),
          tocLine(1, "_Toc2", "Atividade", 55),
          tocLine(2, "_Toc3", "2.1. Consultas", 57),
          tocLine(2, "_Toc4", "2.2. Cursos", 99),
          target("_Toc1", "Percurso", HeadingLevel.HEADING_1),
          paragraph("Texto inventado."),
          target("_Toc2", "Atividade", HeadingLevel.HEADING_1),
          // Styled a level too deep, and one that isn't a heading at all.
          target("_Toc3", "2.1. Consultas", HeadingLevel.HEADING_3),
          new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun("Detalhe fora do índice")] }),
          paragraph("Texto inventado."),
          target("_Toc4", "2.2. Cursos"),
          paragraph("Texto inventado."),
        ],
      },
    ],
  });
  return { id: "only", filename: "CV.docx", document: await parseDocxDocument(await Packer.toBuffer(doc)) };
}

describe("single document with a Word TOC (DIO-91)", () => {
  test("replaces it with an Índice that follows the student's outline", async () => {
    const result = mergeDocuments(await wordTocSource(), []);
    assert.equal(result.replacedStaleToc, true);
    assert.doesNotMatch(result.document.html, /href="#_Toc/);
    assert.equal(result.document.html.match(/>Índice</g)?.length, 1);
    assert.deepEqual(
      result.tocEntries.map((entry) => [entry.tier, entry.number, entry.text]),
      [
        [1, undefined, "Percurso"],
        [1, undefined, "Atividade"],
        [2, undefined, "2.1. Consultas"],
        [2, undefined, "2.2. Cursos"],
      ],
    );
  });

  test("the rendered PDF's Índice has a page number for every entry", async () => {
    const prepared = assembleMultiFileDocument({ sources: [await wordTocSource()], masterPosition: 0, ruleSetId: "lauda" });
    assert.ok(prepared.merge);
    const { report } = await renderPaginatedPdf(prepared.document, {
      candidateName: prepared.candidateName,
      ...prepared.merge,
    });
    for (const heading of prepared.merge.headings) assert.ok(report.headingPages[heading.id], `no page for ${heading.text}`);
  });

  test("a list of tables built by Word is not taken for the Índice", () => {
    const html =
      '<p>Lista de tabelas</p><p><a href="#_Toc1">Tabela 1: Consultas 3</a></p><p><a href="#_Toc2">Tabela 2: Cursos 4</a></p>';
    assert.equal(detectWordToc(splitTopLevelBlocks(html)), undefined);
  });
});
