import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { parseChartXml, paletteColor, DEFAULT_THEME_COLORS } from "./chartXml.ts";
import type { ChartModel } from "./chartXml.ts";
import { formatChartNumber } from "./numberFormat.ts";
import { niceScale, renderChartSvg } from "./renderChart.ts";
import type { ChartTextRenderer } from "./chartText.ts";
import { chartTextRenderer } from "./chartText.ts";
import { placeFloatingFigures } from "./placeCharts.ts";
import { convertDocxCharts, findChartContainers, markFloatingPictures } from "./docxCharts.ts";
import { barChartXml, lineChartXml, pieChartXml, withCharts } from "./testFixtures.ts";
import { buildDocx, paragraph } from "../testFixtures.ts";

/** Labels as plain `<text>`, so tests can read what the chart says. */
const plainText: ChartTextRenderer = {
  width: (text, size) => text.length * size * 0.5,
  draw: (text, x, y, size, anchor) => `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}">${text}</text>`,
};
const labels = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((match) => match[1]);

function parsed(xml: string): ChartModel {
  const result = parseChartXml(xml);
  assert.ok(result.ok, "chart parses");
  return result.chart;
}

describe("parseChartXml (DIO-102)", () => {
  test("reads a bar chart's cached categories, series, values and colours", () => {
    const chart = parsed(
      barChartXml({
        title: "Consultas por ano",
        categories: ["2023", "2024", "2025"],
        series: [
          { name: "Presenciais", values: [120, 135.5, 150], color: "#1F4E79" },
          { name: "Remotas", values: [30, 42, 51] },
        ],
        barDir: "bar",
        grouping: "stacked",
      }),
    );
    assert.equal(chart.kind, "bar");
    assert.equal(chart.barDirection, "bar");
    assert.equal(chart.grouping, "stacked");
    assert.equal(chart.title, "Consultas por ano");
    assert.deepEqual(chart.categories, ["2023", "2024", "2025"]);
    assert.deepEqual(chart.series.map((s) => s.name), ["Presenciais", "Remotas"]);
    assert.deepEqual(chart.series[0].values, [120, 135.5, 150]);
    assert.equal(chart.series[0].color, "#1F4E79", "the fill, not the outline's black");
    assert.equal(chart.series[1].color, undefined, "no fill of its own: the palette's");
    assert.equal(chart.series[0].labels.showValue, true);
    assert.equal(chart.legend, undefined);
  });

  test("reads a pie chart's per-slice colours and legend", () => {
    const chart = parsed(
      pieChartXml({ title: "Distribuição", categories: ["A", "B", "C"], values: [0.5, 0.3, 0.2], pointColors: ["#C00000", "#00B050"], formatCode: "0.0%" }),
    );
    assert.equal(chart.kind, "pie");
    assert.deepEqual(chart.series[0].pointColors, ["#C00000", "#00B050", undefined]);
    assert.equal(chart.series[0].formatCode, "0.0%");
    assert.equal(chart.legend, "r");
    assert.equal(chart.varyColors, true);
  });

  test("a chart type we can't draw is named, not dropped", () => {
    const result = parseChartXml(lineChartXml());
    assert.deepEqual(result, { ok: false, unsupportedType: "linhas" });
  });

  test("theme colours with luminance modifiers resolve like Office's", () => {
    const xml = barChartXml({ categories: ["a"], series: [{ name: "s", values: [1] }] }).replace(
      "<c:invertIfNegative",
      "<c:invertIfNegative",
    ).replace(
      /<c:dLbls>/,
      '<c:spPr><a:solidFill><a:schemeClr val="accent1"><a:lumMod val="50000"/></a:schemeClr></a:solidFill></c:spPr><c:dLbls>',
    );
    const color = parsed(xml).series[0].color;
    assert.ok(color && color !== DEFAULT_THEME_COLORS.accent1, "darkened");
    assert.equal(paletteColor(0, DEFAULT_THEME_COLORS), "#4472C4");
    assert.notEqual(paletteColor(6, DEFAULT_THEME_COLORS), "#4472C4", "the second round of accents is darker");
  });
});

describe("formatChartNumber", () => {
  test("pt-PT decimals, percentages and grouped thousands", () => {
    assert.equal(formatChartNumber(0.1234, "0.0%"), "12,3%");
    assert.equal(formatChartNumber(0.5, "0%"), "50%");
    assert.equal(formatChartNumber(12.5, "General"), "12,5");
    assert.equal(formatChartNumber(42, undefined), "42");
    assert.equal(formatChartNumber(1234567, "#,##0"), "1 234 567");
    assert.equal(formatChartNumber(3.14159, "0.00"), "3,14");
  });

  test("a negative section without a minus shows the magnitude (population pyramids)", () => {
    assert.equal(formatChartNumber(-76, "#,##0;#,##0"), "76");
    assert.equal(formatChartNumber(-76, "General"), "-76");
    assert.equal(formatChartNumber(-76, "#,##0;[Red]-#,##0"), "-76");
  });
});

describe("renderChartSvg", () => {
  test("draws one bar per value, with value labels, category labels and a legend", () => {
    const chart = parsed(
      barChartXml({
        title: "Consultas",
        categories: ["Jan", "Fev", "Mar"],
        series: [
          { name: "Presenciais", values: [10, 20, 30], color: "#1F4E79" },
          { name: "Remotas", values: [5, 6, 7], color: "#C55A11" },
        ],
        legend: "b",
      }),
    );
    const svg = renderChartSvg(chart, 300, 200, plainText);
    assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="300pt" height="200pt" viewBox="0 0 300 200">/);
    assert.equal((svg.match(/fill="#1F4E79"/g) ?? []).length, 3 + 1, "three bars and a legend swatch");
    assert.equal((svg.match(/fill="#C55A11"/g) ?? []).length, 3 + 1);
    const text = labels(svg);
    for (const expected of ["Consultas", "Jan", "Fev", "Mar", "10", "20", "30", "Presenciais", "Remotas"]) {
      assert.ok(text.includes(expected), `shows ${expected}`);
    }
  });

  test("bars grow from zero in proportion to their values", () => {
    const chart = parsed(barChartXml({ categories: ["a", "b"], series: [{ name: "s", values: [10, 40], color: "#112233" }], showValues: false }));
    const heights = [...renderChartSvg(chart, 200, 200, plainText).matchAll(/<rect[^>]*height="([\d.]+)" fill="#112233"/g)].map((m) => Number(m[1]));
    assert.equal(heights.length, 2);
    assert.ok(Math.abs(heights[1] / heights[0] - 4) < 0.05, `40 is four times 10 (${heights})`);
  });

  test("draws a pie slice per category in its own colour, labelled as formatted", () => {
    const chart = parsed(
      pieChartXml({ categories: ["Sim", "Não", "Talvez"], values: [0.5, 0.3, 0.2], pointColors: ["#C00000", "#00B050", "#7030A0"], formatCode: "0.0%" }),
    );
    const svg = renderChartSvg(chart, 300, 200, plainText);
    assert.equal((svg.match(/<path d="M [^"]*" fill="#(C00000|00B050|7030A0)"/g) ?? []).length, 3);
    const text = labels(svg);
    for (const expected of ["50,0%", "30,0%", "20,0%", "Sim", "Não", "Talvez"]) assert.ok(text.includes(expected), `shows ${expected}`);
  });

  test("a single-slice pie is a full circle", () => {
    const chart = parsed(pieChartXml({ categories: ["Tudo"], values: [7], pointColors: ["#C00000"] }));
    assert.match(renderChartSvg(chart, 200, 150, plainText), /<circle [^>]*fill="#C00000"/);
  });

  test("with the embedded font, labels are outlines, not text a system font would draw", () => {
    const chart = parsed(barChartXml({ title: "Título", categories: ["a"], series: [{ name: "s", values: [1] }] }));
    const svg = renderChartSvg(chart, 200, 150, chartTextRenderer());
    assert.doesNotMatch(svg, /<text\b/);
    assert.match(svg, /<g fill="#[0-9A-F]{6}" transform="translate\([^)]*\) scale\([^)]*\)"><path /);
  });

  test("nice scales step by 1, 2, 2.5 or 5 × 10ⁿ", () => {
    assert.deepEqual(niceScale(0, 47).ticks, [0, 10, 20, 30, 40, 50]);
    assert.deepEqual(niceScale(-76, 76, 20).ticks, [-80, -60, -40, -20, 0, 20, 40, 60, 80]);
  });
});

describe("placeFloatingFigures", () => {
  const chart = (figure: string) => `<img src="x" style="width: 100pt" data-lauda-figure="${figure}" />`;

  test("a chart anchored in a text paragraph moves after it, next to its caption", () => {
    const html = `<p>${chart("c0")}Texto corrido.</p><p>Figura 1: Consultas</p><p>Mais texto.</p>`;
    assert.equal(
      placeFloatingFigures(html),
      `<p>Texto corrido.</p><p>${chart("c0")}</p><p>Figura 1: Consultas</p><p>Mais texto.</p>`,
    );
  });

  test("two charts anchored in one paragraph pair with the two captions after it, notes kept with theirs", () => {
    const html = `<p>${chart("c0")}${chart("c1")}Texto.</p><p>Figura 1: A</p><p>Fonte: inventada.</p><p>Figura 2: B</p><p>Fim.</p>`;
    assert.equal(
      placeFloatingFigures(html),
      `<p>Texto.</p><p>${chart("c0")}</p><p>Figura 1: A</p><p>Fonte: inventada.</p><p>${chart("c1")}</p><p>Figura 2: B</p><p>Fim.</p>`,
    );
  });

  test("the charts of one group stay in one paragraph, sharing the width", () => {
    const out = placeFloatingFigures(`<p>${chart("c3")}${chart("c3")}</p><p>Figura 1: Par</p>`);
    assert.equal((out.match(/<p>/g) ?? []).length, 2);
    assert.equal((out.match(/max-width: 50%/g) ?? []).length, 2);
  });

  test("a chart anchored in its own caption goes before it; one in a table caption goes before the caption", () => {
    assert.equal(placeFloatingFigures(`<p>${chart("c0")}Figura 1: X</p>`), `<p>${chart("c0")}</p><p>Figura 1: X</p>`);
    assert.equal(
      placeFloatingFigures(`<p>${chart("c0")}Tabela 2: Y</p><p>Figura 1: X</p><table><tr><td>1</td></tr></table>`),
      `<p>${chart("c0")}</p><p>Figura 1: X</p><p>Tabela 2: Y</p><table><tr><td>1</td></tr></table>`,
    );
  });

  test("a caption one paragraph further down is taken, unless a picture follows it", () => {
    assert.equal(
      placeFloatingFigures(`<h4>${chart("c0")}Secção</h4><p>Texto ao lado.</p><p>Figura 2: Z</p>`),
      `<h4>Secção</h4><p>Texto ao lado.</p><p>${chart("c0")}</p><p>Figura 2: Z</p>`,
    );
    const captionAbove = `<p>${chart("c0")}Secção.</p><p>Texto.</p><p>Figura 2: Z</p><p><img src="y" /></p>`;
    assert.equal(
      placeFloatingFigures(captionAbove),
      `<p>Secção.</p><p>${chart("c0")}</p><p>Texto.</p><p>Figura 2: Z</p><p><img src="y" /></p>`,
    );
  });

  test("pictures that aren't marked are left alone", () => {
    const html = '<p>Logo <img src="x" /> no texto.</p><p>Figura 1: X</p>';
    assert.equal(placeFloatingFigures(html), html);
  });
});

describe("convertDocxCharts", () => {
  test("replaces each chart drawing with an SVG picture and registers the parts", async () => {
    const docx = await withCharts(
      await buildDocx([paragraph("[[CHART:a]]Texto."), paragraph("[[CHART:b]]")]),
      {
        a: { kind: "anchor", chartXml: barChartXml({ categories: ["x"], series: [{ name: "s", values: [1] }] }) },
        b: { kind: "group", chartXml: [pieChartXml({ categories: ["p", "q"], values: [1, 2] }), pieChartXml({ categories: ["r"], values: [3] })] },
      },
    );
    const result = await convertDocxCharts(docx);
    assert.equal(result.chartCount, 3);
    assert.deepEqual(result.unsupported, []);
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(result.buffer);
    const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";
    assert.doesNotMatch(documentXml, /<c:chart\b/);
    assert.doesNotMatch(documentXml, /mc:AlternateContent/, "the group's alternate content is replaced whole");
    assert.equal((documentXml.match(/descr="lauda-chart:0"/g) ?? []).length, 1);
    assert.equal((documentXml.match(/descr="lauda-chart:1"/g) ?? []).length, 2, "both charts of the group are one figure");
    assert.match((await zip.file("[Content_Types].xml")?.async("string")) ?? "", /<Default [^>]*Extension="svg"[^>]*\/>/);
    assert.match((await zip.file("word/media/lauda-chart-1.svg")?.async("string")) ?? "", /^<svg /);
    // The group is drawn at half size: each chart gets half the group's width.
    assert.match(documentXml, /<wp:extent cx="1828800" cy="1143000"\/>[\s\S]*lauda-chart:1/);
  });

  test("a chart type we can't draw becomes a Portuguese warning", async () => {
    const docx = await withCharts(await buildDocx([paragraph("[[CHART:a]]"), paragraph("[[CHART:b]]")]), {
      a: { kind: "inline", chartXml: lineChartXml() },
      b: { kind: "inline", chartXml: lineChartXml() },
    });
    const result = await convertDocxCharts(docx);
    assert.equal(result.chartCount, 0);
    assert.deepEqual(result.unsupported, ["2 gráficos do Word do tipo «linhas», que ainda não sabemos desenhar (não incluídos)"]);
  });

  test("a document without charts or floating pictures is returned as it was", async () => {
    const docx = await buildDocx([paragraph("Só texto.")]);
    const result = await convertDocxCharts(docx);
    assert.equal(result.buffer, docx);
    assert.equal(result.chartCount, 0);
  });

  test("finds charts in document order, a group as one container", () => {
    const xml =
      '<w:p><w:r><w:drawing><wp:inline><c:chart r:id="rA"/></wp:inline></w:drawing></w:r></w:p>' +
      '<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wpg"><w:drawing><wp:anchor><wp:extent cx="200" cy="100"/><wpg:wgp>' +
      '<wpg:grpSpPr><a:xfrm><a:ext cx="200" cy="100"/><a:chOff x="0" y="0"/><a:chExt cx="400" cy="200"/></a:xfrm></wpg:grpSpPr>' +
      '<wpg:graphicFrame><wpg:xfrm><a:off x="0" y="0"/><a:ext cx="200" cy="200"/></wpg:xfrm><c:chart r:id="rB"/></wpg:graphicFrame>' +
      '<wpg:graphicFrame><wpg:xfrm><a:off x="200" y="0"/><a:ext cx="200" cy="200"/></wpg:xfrm><c:chart r:id="rC"/></wpg:graphicFrame>' +
      "</wpg:wgp></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict/></mc:Fallback></mc:AlternateContent></w:r></w:p>";
    const containers = findChartContainers(xml);
    assert.equal(containers.length, 2);
    assert.deepEqual(containers[1].charts, [
      { relId: "rB", widthEmu: 100, heightEmu: 100 },
      { relId: "rC", widthEmu: 100, heightEmu: 100 },
    ]);
    assert.equal(xml.slice(containers[1].start, containers[1].end).startsWith("<mc:AlternateContent>"), true);
  });

  test("floating pictures get a figure marker in front of their own alt text", () => {
    const xml =
      '<w:drawing><wp:anchor><wp:docPr id="1" name="Imagem 1" descr="Mapa"/><pic:pic/></wp:anchor></w:drawing>' +
      '<w:drawing><wp:inline><wp:docPr id="2" name="Imagem 2" descr="Logo"/><pic:pic/></wp:inline></w:drawing>';
    const { xml: marked, count } = markFloatingPictures(xml);
    assert.equal(count, 1);
    assert.match(marked, /descr="lauda-float:1\|Mapa"/);
    assert.match(marked, /descr="Logo"/, "inline pictures are untouched");
  });
});
