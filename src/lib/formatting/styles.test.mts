import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { getRuleSet } from "./ruleSet.ts";
import { buildRuleSetCss, headingSizesPt, resolveChoices } from "./styles.ts";
import { getAllRuleSets } from "./ruleSet.ts";

describe("resolveChoices", () => {
  test("uses the rule set's defaults when nothing is requested", () => {
    const ruleSet = getRuleSet("generic");
    const choices = resolveChoices(ruleSet);
    assert.equal(choices.fontFamily, ruleSet.font.family.default);
    assert.equal(choices.titleSizePt, ruleSet.title.sizePt.default);
  });

  test("honours a valid requested choice", () => {
    const ruleSet = getRuleSet("generic");
    const choices = resolveChoices(ruleSet, { fontFamily: "Arial", titleSizePt: 12 });
    assert.equal(choices.fontFamily, "Arial");
    assert.equal(choices.titleSizePt, 12);
  });

  test("falls back to default for a choice outside the rule set's options", () => {
    const ruleSet = getRuleSet("generic");
    // @ts-expect-error deliberately outside the allowed union, to prove the runtime guard holds
    const choices = resolveChoices(ruleSet, { titleSizePt: 16 });
    assert.equal(choices.titleSizePt, ruleSet.title.sizePt.default);
  });
});

describe("buildRuleSetCss", () => {
  test("margins, font, size and line spacing all match the rule set", () => {
    const ruleSet = getRuleSet("generic");
    const css = buildRuleSetCss(ruleSet, { fontFamily: "Times New Roman", titleSizePt: 14 });
    assert.match(css, /margin: 2\.5cm/);
    assert.match(css, /font-family: "Tinos", serif/);
    assert.match(css, /font-size: 12pt/);
    assert.match(css, /line-height: 1\.5/);
    assert.match(css, /color: black/);
  });

  test("heading styles reflect the requested title size and are bold", () => {
    const ruleSet = getRuleSet("generic");
    const css = buildRuleSetCss(ruleSet, { fontFamily: "Arial", titleSizePt: 12 });
    assert.match(css, /h1, h2, h3 \{[^}]*font-weight: bold;[^}]*font-size: 12pt;/);
    assert.match(css, /font-family: "Arimo", sans-serif/);
  });

  test("headings are kept with the content that follows (DIO-95)", () => {
    const ruleSet = getRuleSet("generic");
    const css = buildRuleSetCss(ruleSet, { fontFamily: "Arial", titleSizePt: 12 });
    assert.match(css, /h1, h2, h3, h4, h5, h6 \{[^}]*break-after: avoid;[^}]*page-break-after: avoid;/);
    assert.match(css, /p \{ orphans: 2; widows: 2; \}/);
  });
});

describe("headingSizesPt (DIO-96)", () => {
  test("MFR subheadings use an allowed title size, never 13 pt", () => {
    const ruleSet = getRuleSet("mfr");
    assert.deepEqual(headingSizesPt(ruleSet, { fontFamily: "Times New Roman", titleSizePt: 14 }), { h1: 14, h2: 14, h3: 12 });
    assert.deepEqual(headingSizesPt(ruleSet, { fontFamily: "Times New Roman", titleSizePt: 12 }), { h1: 12, h2: 12, h3: 12 });
    const css = buildRuleSetCss(ruleSet, { fontFamily: "Times New Roman", titleSizePt: 14 });
    assert.match(css, /h2 \{\s*font-size: 14pt;/);
    assert.doesNotMatch(css, /font-size: 13pt/);
  });

  test("every profile that states typography keeps each heading at the body size or an allowed title size", () => {
    for (const ruleSet of getAllRuleSets().filter((profile) => !profile.silentOn.includes("typography"))) {
      const allowed = [ruleSet.font.sizePt, ...ruleSet.title.sizePt.options];
      for (const titleSizePt of ruleSet.title.sizePt.options) {
        const sizes = headingSizesPt(ruleSet, { fontFamily: ruleSet.font.family.default, titleSizePt });
        for (const [tier, size] of Object.entries(sizes)) {
          assert.ok(allowed.includes(size), `${ruleSet.id} ${tier} at ${size} pt (title ${titleSizePt})`);
        }
      }
    }
  });

  test("a profile silent on typography keeps the stepped hierarchy", () => {
    const ruleSet = getRuleSet("generic");
    assert.ok(ruleSet.silentOn.includes("typography"));
    assert.deepEqual(headingSizesPt(ruleSet, { fontFamily: "Times New Roman", titleSizePt: 14 }), { h1: 14, h2: 13, h3: 12 });
  });
});
