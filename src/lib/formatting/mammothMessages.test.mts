import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { Document, Packer, Paragraph, TextRun } from "docx";
import { categoriseMammothWarning, summariseMammothWarnings } from "./mammothMessages.ts";
import { parseDocxDocument } from "./parseDocx.ts";
import { collectConstraintWarnings } from "./apply.ts";
import { getRuleSet, HOUSE_RULE_SET_ID } from "./ruleSet.ts";

describe("categoriseMammothWarning (DIO-97)", () => {
  test("drops unmapped Word styles: they still render as paragraphs and get restyled", () => {
    for (const message of [
      "Unrecognised paragraph style: 'Normal (Web)' (Style ID: NormalWeb)",
      "Unrecognised paragraph style: 'Body Text' (Style ID: BodyText)",
      "Unrecognised paragraph style: 'TOC Heading' (Style ID: TOCHeading)",
      "Unrecognised run style: 'Hyperlink' (Style ID: Hyperlink)",
      "paragraph style with ID Normal1 was referenced but not defined in the document",
      "Unsupported break type: column",
    ]) {
      assert.equal(categoriseMammothWarning(message), null, message);
    }
  });

  test("drops VML drawing attributes such as a shape's lock", () => {
    for (const name of ["o:lock", "v:stroke", "v:path", "v:fill", "v:formulas", "w10:wrap", "w:permStart"]) {
      assert.equal(categoriseMammothWarning(`An unrecognised element was ignored: ${name}`), null, name);
    }
  });

  test("drops drawing attributes mammoth reports by namespace URI (o:lock has no prefix in mammoth)", () => {
    for (const name of [
      "{urn:schemas-microsoft-com:office:office}lock",
      "{urn:schemas-microsoft-com:office:office}extrusion",
      "{urn:schemas-microsoft-com:vml}stroke",
      "{urn:schemas-microsoft-com:office:word}wrap",
      "office-word:wrap",
    ]) {
      assert.equal(categoriseMammothWarning(`An unrecognised element was ignored: ${name}`), null, name);
    }
  });

  test("a URI-form element from another namespace is still surfaced", () => {
    assert.equal(
      categoriseMammothWarning("An unrecognised element was ignored: {http://example.com/unknown}thing"),
      "element",
    );
  });

  test("keeps elements that can carry content", () => {
    assert.equal(categoriseMammothWarning("An unrecognised element was ignored: v:textpath"), "element");
    assert.equal(categoriseMammothWarning("An unrecognised element was ignored: w:object"), "element");
    assert.equal(
      categoriseMammothWarning("A w:sym element with an unsupported character was ignored: char F0FC in font Foo"),
      "symbol",
    );
    assert.equal(
      categoriseMammothWarning("unexpected non-cell element in table row, cell merging may be incorrect"),
      "table-merge",
    );
    assert.equal(categoriseMammothWarning("Could not find image file for a:blip element"), "image");
  });

  test("an unknown message is still surfaced, never dropped", () => {
    assert.equal(categoriseMammothWarning("Something new from a future mammoth"), "element");
  });
});

describe("summariseMammothWarnings (DIO-97)", () => {
  test("nothing left when every message is about styles or drawing attributes", () => {
    assert.deepEqual(
      summariseMammothWarnings([
        "Unrecognised paragraph style: 'Normal (Web)' (Style ID: NormalWeb)",
        "Unrecognised paragraph style: 'Body Text' (Style ID: BodyText)",
        "Unrecognised paragraph style: 'toc 1' (Style ID: TOC1)",
        "An unrecognised element was ignored: o:lock",
      ]),
      [],
    );
  });

  test("one counted pt-PT detail per kind, each with something to check, no raw names", () => {
    const details = summariseMammothWarnings([
      "An unrecognised element was ignored: w:object",
      "An unrecognised element was ignored: w:object",
      "An unrecognised element was ignored: v:textpath",
      "Could not find image file for a:blip element",
    ]);
    assert.equal(details.length, 2);
    assert.match(details[0], /^3 elementos do Word/);
    assert.match(details[1], /^uma imagem/);
    for (const detail of details) {
      assert.match(detail, /confirma/);
      assert.doesNotMatch(detail, /w:object|v:textpath|a:blip|unrecognised/i);
    }
  });
});

describe("parsing a document with internal Word styles (DIO-97)", () => {
  async function docxWithStyles(): Promise<Buffer> {
    const doc = new Document({
      styles: {
        paragraphStyles: [
          { id: "NormalWeb", name: "Normal (Web)", run: {} },
          { id: "BodyText", name: "Body Text", run: {} },
        ],
      },
      sections: [
        {
          children: [
            new Paragraph({ style: "NormalWeb", children: [new TextRun("Estágio de Cirurgia Geral")] }),
            new Paragraph({ style: "BodyText", children: [new TextRun("Bloco operatório, 2024.")] }),
          ],
        },
      ],
    });
    return Packer.toBuffer(doc);
  }

  test("keeps the text and reports no unsupported structure", async () => {
    const parsed = await parseDocxDocument(await docxWithStyles());
    assert.deepEqual(parsed.unsupportedStructures, []);
    assert.match(parsed.html, /Estágio de Cirurgia Geral/);
    assert.match(parsed.html, /Bloco operatório, 2024\./);
  });

  test("the student sees no warning about those styles", async () => {
    const parsed = await parseDocxDocument(await docxWithStyles());
    const warnings = collectConstraintWarnings(parsed, getRuleSet(HOUSE_RULE_SET_ID));
    assert.deepEqual(warnings, []);
  });
});
