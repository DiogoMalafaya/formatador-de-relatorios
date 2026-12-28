import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mergeDocuments } from "./merge.ts";
import { applyFormatting } from "../formatting/apply.ts";
import { parseDocxDocument } from "../formatting/parseDocx.ts";
import { buildDocx, heading, paragraph } from "../formatting/testFixtures.ts";
import { HeadingLevel, Paragraph } from "docx";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { assembleMultiFileDocument } from "../rendering/prepareDocument.ts";
import { renderPaginatedPdf } from "../pdf/renderPaginated.ts";

// Invented content only — see testFixtures.ts. The shape is a real CV's: a
// cover and a rosto, then a section titled in a plain paragraph.
const COVER = [
  "Curriculum Vitæ",
  "Leonor Inventada Matos",
  "Orientador de Formação: Dr. Pessoa Fictícia",
  "USF Imaginária | ULS Inventada",
  "Curriculum Vitæ",
  "Documento a submeter à prova de discussão curricular",
  "ASSINATURA DIGITAL",
];
const NOTICE = "Página intencionalmente deixada em branco.";
const FRONT = ["Estrutura do Documento", "O documento está organizado em três volumes.", NOTICE];

const children = (...rest: Parameters<typeof buildDocx>[0]) => [...[...COVER, ...FRONT].map(paragraph), ...rest];
const sections = () => [heading(1, "Formação"), paragraph("Texto inventado."), paragraph(NOTICE)];

function assertCoverGone(hyphenated: string) {
  const html = hyphenated.replaceAll("\u00AD", "");
  for (const line of [...COVER.slice(1), "deixada em branco"]) assert.ok(!html.includes(line), line);
  assert.match(html, /Estrutura do Documento/);
  assert.match(html, /três volumes/);
}

describe("a document that already has a cover (DIO-92)", () => {
  test("with sections: the cover and the blank-page notes are dropped", async () => {
    const document = await parseDocxDocument(await buildDocx(children(...sections())));
    const result = mergeDocuments({ id: "only", document }, []);
    assertCoverGone(result.document.html);
    assert.equal(result.candidateName, "Leonor Inventada Matos");
    assert.ok(result.warnings.some((w) => w.code === "source-cover-replaced"));
  });

  test("without sections (single-file path): the same", async () => {
    const formatted = await applyFormatting(await buildDocx(children(paragraph("Texto inventado."))), {
      ruleSetId: "lauda",
    });
    assertCoverGone(formatted.html);
    assert.ok(formatted.warnings.some((w) => w.code === "source-cover-replaced"));
  });

  test("a file that is nothing but cover lines keeps them", async () => {
    const formatted = await applyFormatting(await buildDocx(COVER.map(paragraph)), { ruleSetId: "lauda" });
    assert.match(formatted.html, /Leonor Inventada Matos/);
  });
});

describe("a «Nome:» line under the document title (DIO-113)", () => {
  const NAME = "Interno Teste QA (dados fictícios)";
  const TITLE = "Curriculum Vitae - Teste QA";
  const titles = {
    "Title style": () => new Paragraph({ text: TITLE, heading: HeadingLevel.TITLE }),
    "Heading 1": () => heading(1, TITLE),
    "plain paragraph": () => paragraph(TITLE),
  };
  const chapters = () =>
    ["Introdução", "Formação"].flatMap((title) => [heading(1, title), paragraph("Texto inventado.")]);

  async function assemble(children: Parameters<typeof buildDocx>[0]) {
    const document = await parseDocxDocument(await buildDocx(children));
    const prepared = assembleMultiFileDocument({
      sources: [{ id: "only", filename: "CV.docx", document }],
      masterPosition: 0,
      ruleSetId: "pediatria",
    });
    return { prepared, html: prepared.document.html.replaceAll("\u00AD", "") };
  }

  for (const [style, title] of Object.entries(titles)) {
    test(`goes with the title (${style}), and the cover keeps the name`, async () => {
      const { prepared, html } = await assemble([title(), paragraph(`Nome: ${NAME}`), ...chapters()]);
      assert.doesNotMatch(html, /Nome:/);
      assert.equal(prepared.candidateName, NAME);
    });
  }

  test("the Índice follows the rosto, with no page in between", async () => {
    const { prepared } = await assemble([titles["Title style"](), paragraph(`Nome: ${NAME}`), ...chapters()]);
    assert.ok(prepared.merge);
    const { pdf } = await renderPaginatedPdf(prepared.document, {
      candidateName: prepared.candidateName,
      ...prepared.merge,
    });
    const loading = getDocument({ data: new Uint8Array(pdf) });
    const content = await (await (await loading.promise).getPage(3)).getTextContent();
    const text = content.items.map((item) => ("str" in item ? item.str : "")).join(" ");
    await loading.destroy();
    assert.match(text, /Índice/i);
  });

  test("stays when it opens a list of personal details, or shares its line", async () => {
    const list = [paragraph(`Nome: ${NAME}`), paragraph("Nacionalidade: Inventada")];
    const shared = [paragraph(`Nome: ${NAME} | Nacionalidade: Inventada`)];
    for (const lines of [list, shared]) {
      const { html } = await assemble([titles["Title style"](), ...lines, ...chapters()]);
      assert.match(html, /Nome:/);
      assert.match(html, /Nacionalidade:/);
    }
  });
});
