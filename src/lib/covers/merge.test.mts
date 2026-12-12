import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mergeCoverWithDocument } from "./merge.ts";
import { COVER_TEMPLATES } from "./templates.ts";
import { applyFormatting } from "../formatting/apply.ts";
import { HOUSE_RULE_SET_ID } from "../formatting/ruleSet.ts";
import { buildDocx, heading, paragraph } from "../formatting/testFixtures.ts";

describe("mergeCoverWithDocument", () => {
  test("prepends the cover as a distinct, page-broken section before the CV body", async () => {
    const buffer = await buildDocx([heading(1, "Ana Pereira"), paragraph("Experiência profissional.")]);
    const document = await applyFormatting(buffer, { ruleSetId: HOUSE_RULE_SET_ID });

    const merged = mergeCoverWithDocument(document, { candidateName: document.extractedCandidateName });

    const coverIndex = merged.html.indexOf('class="cover-page');
    // Body prose carries soft hyphens (DIO-52); a capitalised word has none.
    const bodyIndex = merged.html.indexOf("Experiência");
    assert.ok(coverIndex >= 0 && coverIndex < bodyIndex, "cover must come before the CV body");
    assert.match(merged.html, /Ana Pereira/);
    assert.match(merged.css, /page-break-after: always/);
  });

  test("falls back to a placeholder name when none was extracted", async () => {
    const buffer = await buildDocx([paragraph("Texto sem nome óbvio à cabeça, com bastantes palavras para não parecer um nome próprio de todo.")]);
    const document = await applyFormatting(buffer, { ruleSetId: HOUSE_RULE_SET_ID });

    const merged = mergeCoverWithDocument(document, { candidateName: document.extractedCandidateName });

    assert.match(merged.html, /Candidato\(a\)/);
  });

  test("escapes a candidate name pulled from the document before it reaches the HTML", async () => {
    const buffer = await buildDocx([heading(1, "<script>alert(1)</script>")]);
    const document = await applyFormatting(buffer, { ruleSetId: HOUSE_RULE_SET_ID });

    const merged = mergeCoverWithDocument(document, { candidateName: document.extractedCandidateName });

    assert.doesNotMatch(merged.html, /<script>/);
    assert.match(merged.html, /&lt;script&gt;/);
  });

  test("falls back to the first template for an unknown coverId", async () => {
    const buffer = await buildDocx([heading(1, "Nome Teste")]);
    const document = await applyFormatting(buffer, { ruleSetId: HOUSE_RULE_SET_ID });

    const merged = mergeCoverWithDocument(document, { coverId: "does-not-exist" });

    assert.match(merged.html, new RegExp(`cover-${COVER_TEMPLATES[0].id}`));
  });

  test("selects the requested cover template", async () => {
    const buffer = await buildDocx([heading(1, "Nome Teste")]);
    const document = await applyFormatting(buffer, { ruleSetId: HOUSE_RULE_SET_ID });
    const target = COVER_TEMPLATES[1];

    const merged = mergeCoverWithDocument(document, { coverId: target.id });

    assert.match(merged.html, new RegExp(`cover-${target.id}`));
  });

  test("preserves the rest of the FormattedDocument shape", async () => {
    const buffer = await buildDocx([heading(1, "Nome Teste")]);
    const document = await applyFormatting(buffer, { ruleSetId: HOUSE_RULE_SET_ID });

    const merged = mergeCoverWithDocument(document);

    assert.equal(merged.ruleSet, document.ruleSet);
    assert.equal(merged.warnings, document.warnings);
  });

  describe("página de rosto and signatures (DIO-50)", () => {
    const details = {
      hospital: "Hospital Imaginário",
      city: "Vila Inventada",
      orientador: "Dra. Orientadora Fictícia",
    };
    const formatted = async (ruleSetId: string) =>
      applyFormatting(await buildDocx([heading(1, "Nome Teste"), paragraph("Corpo.")]), { ruleSetId });

    test("cover and rosto carry the internato and the local de formação", async () => {
      const merged = mergeCoverWithDocument(await formatted("mfr"), {
        candidateName: "Nome Teste",
        specialtyNamePt: "Medicina Física e de Reabilitação",
        details,
      });
      const [cover, rest] = merged.html.split('<section class="rosto-page">');
      assert.match(cover, /Internato Médico de Medicina Física e de Reabilitação/);
      assert.match(cover, /Hospital Imaginário, Vila Inventada/);
      assert.match(rest, /Exame final de habilitação ao grau de Especialista em Medicina Física e de Reabilitação/);
      assert.ok(merged.html.indexOf("rosto-page") < merged.html.indexOf("Corpo."), "the rosto precedes the CV");
      assert.match(merged.html, /<div id="dio50-rosto-start" class="page-map-marker"/);
    });

    test("a city already in the institution is printed once on the cover and the rosto (DIO-99)", async () => {
      const merged = mergeCoverWithDocument(await formatted("mfr"), {
        candidateName: "Nome Teste",
        details: { hospital: "Unidade Local de Saúde Imaginária, Centro de Saúde da Ribeira, Vila Inventada", city: "Vila Inventada" },
      });
      const [cover, rest] = merged.html.split('<section class="rosto-page">');
      const rosto = rest.split("</section>")[0];
      for (const [name, html] of [["cover", cover], ["rosto", rosto]]) {
        assert.equal(html.match(/Vila Inventada/g)?.length, 1, name);
      }
      assert.match(cover, /Centro de Saúde da Ribeira, Vila Inventada/);
    });

    test("MFR always gets both rosto signature blocks and the candidate's on the last page", async () => {
      const merged = mergeCoverWithDocument(await formatted("mfr"), { candidateName: "Nome Teste", details });
      assert.match(merged.html, /Orientador\(a\) de Formação<\/p><p>Dra\. Orientadora Fictícia<\/p>/);
      assert.match(merged.html, /Diretor\(a\) do Serviço<\/p><\/div>/, "an unnamed signatory still gets a line");
      assert.ok(merged.html.trimEnd().endsWith("</section>"));
      assert.match(merged.html, /<section class="candidate-signature"><p>Vila Inventada, [^<]+<\/p>.*O\(A\) Candidato\(a\)/);
      assert.ok(merged.html.indexOf("candidate-signature") > merged.html.indexOf("Corpo."), "signed after the content");
    });

    test("every profile gets both rosto signature lines when no signatory is named (DIO-84)", async () => {
      for (const ruleSetId of [HOUSE_RULE_SET_ID, "pediatria", "mfr"]) {
        const merged = mergeCoverWithDocument(await formatted(ruleSetId), {
          details: { hospital: "H", city: "C" },
        });
        const rosto = merged.html.split('<section class="rosto-page">')[1].split("</section>")[0];
        assert.equal(rosto.match(/class="signature-line"/g)?.length, 2, ruleSetId);
        assert.match(rosto, /Orientador\(a\) de Formação<\/p><\/div>/, ruleSetId);
        assert.match(rosto, /Diretor\(a\) do Serviço<\/p><\/div>/, ruleSetId);
      }
    });

    test("no candidate signature where the profile doesn't require one", async () => {
      const merged = mergeCoverWithDocument(await formatted(HOUSE_RULE_SET_ID), { details });
      assert.doesNotMatch(merged.html, /candidate-signature/);
    });

    test("the name the student typed wins over the one read from the document", async () => {
      const merged = mergeCoverWithDocument(await formatted(HOUSE_RULE_SET_ID), {
        candidateName: "Nome Lido",
        details: { ...details, candidateName: "Nome Escolhido" },
      });
      assert.doesNotMatch(merged.html, /Nome Lido/);
      assert.match(merged.html, /Nome Escolhido/);
    });

    test("escapes everything the student typed", async () => {
      const merged = mergeCoverWithDocument(await formatted("mfr"), {
        details: { hospital: "<b>H</b>", city: "C & D", diretor: '"x"' },
      });
      assert.doesNotMatch(merged.html, /<b>H<\/b>/);
      assert.match(merged.html, /&lt;b&gt;H&lt;\/b&gt;, C &amp; D/);
    });
  });

  describe("Nº Ordem dos Médicos on the cover (DIO-103)", () => {
    const base = { hospital: "Hospital Imaginário", city: "Vila Inventada" };
    const formatted = async () =>
      applyFormatting(await buildDocx([heading(1, "Nome Teste"), paragraph("Corpo.")]), { ruleSetId: "mfr" });
    const coverOf = (html: string) => html.split('<section class="rosto-page">')[0];

    test("every template prints it on the cover, after the local de formação, when given", async () => {
      const document = await formatted();
      for (const template of COVER_TEMPLATES) {
        const merged = mergeCoverWithDocument(document, {
          coverId: template.id,
          candidateName: "Nome Teste",
          details: { ...base, numeroOrdem: "99999" },
        });
        const cover = coverOf(merged.html);
        assert.match(cover, /<p class="cover-line">Nº Ordem dos Médicos: 99999<\/p>/, template.id);
        assert.ok(cover.indexOf("Nº Ordem dos Médicos") > cover.indexOf("Hospital Imaginário, Vila Inventada"), template.id);
        assert.equal(merged.html.match(/Nº Ordem dos Médicos/g)?.length, 1, `${template.id}: cover only, not the rosto`);
      }
    });

    test("without it the cover is exactly what it was", async () => {
      const document = await formatted();
      for (const template of COVER_TEMPLATES) {
        const options = { coverId: template.id, candidateName: "Nome Teste", dateLabel: "dezembro de 2026" };
        const without = mergeCoverWithDocument(document, { ...options, details: base });
        const blank = mergeCoverWithDocument(document, { ...options, details: { ...base, numeroOrdem: "" } });
        assert.doesNotMatch(without.html, /Ordem dos Médicos/, template.id);
        assert.equal(blank.html, without.html, template.id);
      }
    });

    test("escapes the value", async () => {
      const merged = mergeCoverWithDocument(await formatted(), {
        details: { ...base, numeroOrdem: "<i>1</i> & 2" },
      });
      assert.doesNotMatch(merged.html, /<i>1<\/i>/);
      assert.match(merged.html, /Nº Ordem dos Médicos: &lt;i&gt;1&lt;\/i&gt; &amp; 2/);
    });
  });
});
