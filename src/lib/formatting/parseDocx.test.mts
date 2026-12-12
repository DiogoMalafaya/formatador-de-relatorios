import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { ImageRun, Paragraph, TextRun } from "docx";
import { parseDocxDocument } from "./parseDocx.ts";
import { barChartXml, pieChartXml, withCharts } from "./charts/testFixtures.ts";
import {
  bulletItem,
  buildDocx,
  heading,
  imageParagraph,
  nestedTable,
  paragraph,
  simpleTable,
  syntheticPng,
} from "./testFixtures.ts";

describe("parseDocxDocument", () => {
  test("preserves heading hierarchy", async () => {
    const buffer = await buildDocx([
      heading(1, "Formação"),
      heading(2, "Estágios"),
      heading(3, "Internato"),
    ]);
    const parsed = await parseDocxDocument(buffer);
    assert.equal(parsed.headingCounts.h1, 1);
    assert.equal(parsed.headingCounts.h2, 1);
    assert.equal(parsed.headingCounts.h3, 1);
    assert.match(parsed.html, /<h1>Formação<\/h1>/);
    assert.match(parsed.html, /<h2>Estágios<\/h2>/);
    assert.match(parsed.html, /<h3>Internato<\/h3>/);
  });

  test("Portuguese diacritics survive parsing", async () => {
    const text = "Não há dúvida: história clínica, secção, formação e avaliação.";
    const buffer = await buildDocx([paragraph(text)]);
    const parsed = await parseDocxDocument(buffer);
    assert.match(parsed.html, /Não há dúvida: história clínica, secção, formação e avaliação\./);
  });

  test("preserves list content", async () => {
    const buffer = await buildDocx([bulletItem("Primeiro item"), bulletItem("Segundo item")]);
    const parsed = await parseDocxDocument(buffer);
    assert.match(parsed.html, /<li>Primeiro item<\/li>/);
    assert.match(parsed.html, /<li>Segundo item<\/li>/);
  });

  test("counts a top-level table and preserves its content", async () => {
    const buffer = await buildDocx([simpleTable([["Ano", "Rotação"], ["1", "Medicina Interna"]])]);
    const parsed = await parseDocxDocument(buffer);
    assert.equal(parsed.tableCount, 1);
    assert.match(parsed.html, /<table>/);
    assert.match(parsed.html, /Medicina Interna/);
  });

  test("no tables in a document without one", async () => {
    const buffer = await buildDocx([paragraph("Sem tabelas aqui.")]);
    const parsed = await parseDocxDocument(buffer);
    assert.equal(parsed.tableCount, 0);
  });

  test("flags a nested table as an unsupported structure, without counting it as top-level", async () => {
    const buffer = await buildDocx([nestedTable()]);
    const parsed = await parseDocxDocument(buffer);
    assert.equal(parsed.tableCount, 1);
    assert.ok(
      parsed.unsupportedStructures.some((s) => /tabela aninhada/.test(s)),
      `expected a nested-table warning, got: ${JSON.stringify(parsed.unsupportedStructures)}`,
    );
  });

  test("counts an embedded image and keeps it in the output (warn, don't strip)", async () => {
    const buffer = await buildDocx([imageParagraph()]);
    const parsed = await parseDocxDocument(buffer);
    assert.equal(parsed.imageCount, 1);
    assert.match(parsed.html, /<img src="data:image\/png;base64,/);
  });

  test("word count reflects visible text only, not markup", async () => {
    const buffer = await buildDocx([heading(1, "Título"), paragraph("um dois três quatro")]);
    const parsed = await parseDocxDocument(buffer);
    assert.equal(parsed.wordCount, 5);
  });

  describe("Word charts (DIO-102)", () => {
    test("a floating chart becomes a figure of its own, next to its caption, in document order", async () => {
      const docx = await withCharts(
        await buildDocx([
          paragraph("[[CHART:a]]Texto ao lado do gráfico."),
          paragraph("Figura 1: Consultas por mês"),
          paragraph("[[CHART:b]]"),
          paragraph("Figura 2: Distribuição"),
        ]),
        {
          a: { kind: "anchor", chartXml: barChartXml({ categories: ["Jan", "Fev"], series: [{ name: "Total", values: [3, 4] }] }) },
          b: { kind: "inline", chartXml: pieChartXml({ categories: ["A", "B"], values: [1, 1] }) },
        },
      );
      const parsed = await parseDocxDocument(docx);
      assert.equal(parsed.imageCount, 2, "charts count as images");
      const svgImg = '<img alt="Gráfico" src="data:image/svg\\+xml;base64,[^"]+" data-lauda-img="\\d" style="width: 288pt" />';
      assert.match(
        parsed.html,
        new RegExp(
          `^<p>Texto ao lado do gráfico\\.</p><p>${svgImg}</p><p>Figura 1: Consultas por mês</p><p>${svgImg}</p><p>Figura 2: Distribuição</p>$`,
        ),
      );
    });

    test("an unsupported chart type is reported in Portuguese", async () => {
      const { lineChartXml } = await import("./charts/testFixtures.ts");
      const docx = await withCharts(await buildDocx([paragraph("[[CHART:a]]")]), { a: { kind: "inline", chartXml: lineChartXml() } });
      const parsed = await parseDocxDocument(docx);
      assert.equal(parsed.imageCount, 0);
      assert.ok(parsed.unsupportedStructures.some((s) => /gráfico do Word do tipo «linhas»/.test(s)));
    });

    test("a floating picture leaves the paragraph it's anchored to and keeps its alt text", async () => {
      const docx = await buildDocx([
        new Paragraph({
          children: [
            new ImageRun({
              data: syntheticPng(40, 30, 3),
              type: "png",
              transformation: { width: 40, height: 30 },
              altText: { name: "Mapa", description: "Mapa da região", title: "Mapa" },
              floating: { horizontalPosition: { offset: 0 }, verticalPosition: { offset: 0 } },
            }),
            new TextRun("Texto com uma imagem flutuante."),
          ],
        }),
        paragraph("Figura 1: Mapa"),
      ]);
      const parsed = await parseDocxDocument(docx);
      assert.match(parsed.html, /^<p>Texto com uma imagem flutuante\.<\/p><p><img [^>]*alt="Mapa da região"[^>]*\/><\/p><p>Figura 1: Mapa<\/p>$/);
    });

    test("an inline picture inside text stays where it is", async () => {
      const docx = await buildDocx([
        new Paragraph({
          children: [new TextRun("Antes "), new ImageRun({ data: syntheticPng(10, 10, 4), type: "png", transformation: { width: 10, height: 10 } }), new TextRun(" depois.")],
        }),
      ]);
      const parsed = await parseDocxDocument(docx);
      assert.match(parsed.html, /^<p>Antes <img [^>]*\/> depois\.<\/p>$/);
      assert.doesNotMatch(parsed.html, /data-lauda-figure/);
    });
  });
});
