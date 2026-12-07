import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { extractCandidateName } from "./extractName.ts";
import { parseDocxDocument } from "./parseDocx.ts";
import { buildDocx, heading, paragraph } from "./testFixtures.ts";
import { applyFormatting } from "./apply.ts";
import { HeadingLevel, Paragraph, TextRun } from "docx";

describe("extractCandidateName", () => {
  test("prefers the first heading over the first paragraph", async () => {
    const buffer = await buildDocx([heading(1, "Maria Silva"), paragraph("Médica interna.")]);
    const parsed = await parseDocxDocument(buffer);
    assert.equal(extractCandidateName(parsed), "Maria Silva");
  });

  test("falls back to the first paragraph when there is no heading", async () => {
    const buffer = await buildDocx([paragraph("João Costa"), paragraph("Outro texto.")]);
    const parsed = await parseDocxDocument(buffer);
    assert.equal(extractCandidateName(parsed), "João Costa");
  });

  test("returns undefined for an empty document", async () => {
    const buffer = await buildDocx([]);
    const parsed = await parseDocxDocument(buffer);
    assert.equal(extractCandidateName(parsed), undefined);
  });

  test("rejects an implausibly long first line rather than guessing", async () => {
    const longLine = Array.from({ length: 30 }, (_, i) => `palavra${i}`).join(" ");
    const buffer = await buildDocx([paragraph(longLine)]);
    const parsed = await parseDocxDocument(buffer);
    assert.equal(extractCandidateName(parsed), undefined);
  });
});

describe("extractCandidateName under a document title (DIO-83)", () => {
  const title = new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun("Curriculum Vitae - Teste QA")] });

  async function nameOf(children: Paragraph[]) {
    return extractCandidateName(await parseDocxDocument(await buildDocx(children)));
  }

  test("takes the «Nome:» line over the Title paragraph", async () => {
    const children = [title, heading(1, "Dados pessoais"), paragraph("Nome: Interno Teste QA")];
    assert.equal(await nameOf(children), "Interno Teste QA");
  });

  test("stops the «Nome:» line at the next field on it", async () => {
    const children = [paragraph("Curriculum Vitæ"), paragraph("Nome: Maria da Silva | Data de Nascimento: 6 de julho de 1995")];
    assert.equal(await nameOf(children), "Maria da Silva");
  });

  test("takes the name written under the title", async () => {
    const children = [paragraph("Curriculum Vitae"), paragraph("Maria da Silva"), heading(1, "Introdução")];
    assert.equal(await nameOf(children), "Maria da Silva");
  });

  test("reads only the first line of the paragraph under the title", async () => {
    const lines = new Paragraph({
      children: [new TextRun("Maria da Silva"), new TextRun({ text: "Internato de Medicina Geral", break: 1 })],
    });
    assert.equal(await nameOf([paragraph("Curriculum Vitæ"), lines]), "Maria da Silva");
  });

  test("finds none rather than using the title or a section heading", async () => {
    assert.equal(await nameOf([title, heading(1, "Introdução"), paragraph("Texto do capítulo.")]), undefined);
  });
});

describe("dropping the document title (DIO-83)", () => {
  test("the Title paragraph is not repeated in the formatted body", async () => {
    const buffer = await buildDocx([paragraph("Curriculum Vitae - Teste QA"), paragraph("Nome: Interno Teste QA")]);
    const formatted = await applyFormatting(buffer, { ruleSetId: "lauda" });
    assert.doesNotMatch(formatted.html, /Curriculum Vitae/);
    assert.match(formatted.html, /Interno Teste QA/);
    assert.equal(formatted.extractedCandidateName, "Interno Teste QA");
  });

  test("a sentence that starts with the phrase is kept", async () => {
    const buffer = await buildDocx([paragraph("Curriculum vitae elaborado para o exame final.")]);
    const formatted = await applyFormatting(buffer, { ruleSetId: "lauda" });
    assert.match(formatted.html, /para o exame final/);
  });
});
