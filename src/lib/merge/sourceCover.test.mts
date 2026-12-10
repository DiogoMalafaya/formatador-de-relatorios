import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mergeDocuments } from "./merge.ts";
import { applyFormatting } from "../formatting/apply.ts";
import { parseDocxDocument } from "../formatting/parseDocx.ts";
import { buildDocx, heading, paragraph } from "../formatting/testFixtures.ts";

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
