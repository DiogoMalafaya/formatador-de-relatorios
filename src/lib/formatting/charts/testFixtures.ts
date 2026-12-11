/**
 * Synthetic Word charts for tests (DIO-102). Invented data only.
 *
 * The `docx` package can't write charts, so a test document is built with
 * marker paragraphs (`[[CHART:name]]`) and the markers are then replaced by
 * real DrawingML chart drawings, with their chart parts, relationships and
 * content types, the way Word stores them.
 */

import JSZip from "jszip";

export interface FixtureSeries {
  name: string;
  values: number[];
  /** `#rrggbb`; omitted means the theme palette. */
  color?: string;
}

export function barChartXml(options: {
  title?: string;
  categories: string[];
  series: FixtureSeries[];
  barDir?: "col" | "bar";
  grouping?: "clustered" | "stacked" | "percentStacked";
  formatCode?: string;
  showValues?: boolean;
  legend?: "r" | "b";
}): string {
  const plot =
    `<c:barChart><c:barDir val="${options.barDir ?? "col"}"/><c:grouping val="${options.grouping ?? "clustered"}"/><c:varyColors val="0"/>` +
    options.series.map((series, i) => seriesXml(series, i, options.categories, options.formatCode, options.showValues)).join("") +
    `<c:gapWidth val="150"/>${options.grouping && options.grouping !== "clustered" ? '<c:overlap val="100"/>' : ""}<c:axId val="1"/><c:axId val="2"/></c:barChart>` +
    `<c:catAx><c:axId val="1"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/></c:catAx>` +
    `<c:valAx><c:axId val="2"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines/><c:numFmt formatCode="General" sourceLinked="1"/></c:valAx>`;
  return chartSpace(plot, options.title, options.legend);
}

export function pieChartXml(options: {
  title?: string;
  categories: string[];
  values: number[];
  pointColors?: string[];
  formatCode?: string;
  showValues?: boolean;
  doughnut?: boolean;
}): string {
  const points = (options.pointColors ?? [])
    .map((color, i) => `<c:dPt><c:idx val="${i}"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="${color.replace("#", "")}"/></a:solidFill></c:spPr></c:dPt>`)
    .join("");
  const series = seriesXml({ name: "Série 1", values: options.values }, 0, options.categories, options.formatCode, options.showValues, points);
  const tag = options.doughnut ? "c:doughnutChart" : "c:pieChart";
  const plot = `<${tag}><c:varyColors val="1"/>${series}<c:firstSliceAng val="0"/>${options.doughnut ? '<c:holeSize val="50"/>' : ""}</${tag}>`;
  return chartSpace(plot, options.title, "r");
}

/** A chart type the renderer doesn't draw, to exercise the warning. */
export function lineChartXml(): string {
  const plot =
    `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>` +
    seriesXml({ name: "Linha", values: [1, 2, 3] }, 0, ["a", "b", "c"]) +
    `<c:axId val="1"/><c:axId val="2"/></c:lineChart>`;
  return chartSpace(plot, "Evolução", undefined);
}

function seriesXml(
  series: FixtureSeries,
  index: number,
  categories: string[],
  formatCode = "General",
  showValues = true,
  extra = "",
): string {
  const fill = series.color ? `<c:spPr><a:solidFill><a:srgbClr val="${series.color.replace("#", "")}"/></a:solidFill><a:ln><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></c:spPr>` : "";
  const cats = categories.map((cat, i) => `<c:pt idx="${i}"><c:v>${escapeXml(cat)}</c:v></c:pt>`).join("");
  const vals = series.values.map((value, i) => `<c:pt idx="${i}"><c:v>${value}</c:v></c:pt>`).join("");
  return (
    `<c:ser><c:idx val="${index}"/><c:order val="${index}"/>` +
    `<c:tx><c:strRef><c:f>Folha1!$B$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${escapeXml(series.name)}</c:v></c:pt></c:strCache></c:strRef></c:tx>` +
    fill +
    extra +
    `<c:dLbls><c:showLegendKey val="0"/><c:showVal val="${showValues ? 1 : 0}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/></c:dLbls>` +
    `<c:cat><c:strRef><c:f>Folha1!$A$2:$A$9</c:f><c:strCache><c:ptCount val="${categories.length}"/>${cats}</c:strCache></c:strRef></c:cat>` +
    `<c:val><c:numRef><c:f>Folha1!$B$2:$B$9</c:f><c:numCache><c:formatCode>${escapeXml(formatCode)}</c:formatCode><c:ptCount val="${series.values.length}"/>${vals}</c:numCache></c:numRef></c:val>` +
    `</c:ser>`
  );
}

function chartSpace(plot: string, title: string | undefined, legend: "r" | "b" | undefined): string {
  const titleXml = title
    ? `<c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>${escapeXml(title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>`
    : `<c:autoTitleDeleted val="1"/>`;
  const legendXml = legend ? `<c:legend><c:legendPos val="${legend}"/><c:overlay val="0"/></c:legend>` : "";
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<c:chart>${titleXml}<c:plotArea><c:layout/>${plot}</c:plotArea>${legendXml}<c:plotVisOnly val="1"/></c:chart>` +
    `<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>`
  );
}

/* ----------------------------- documents with charts ----------------------------- */

export type ChartPlacement =
  /** An inline chart, alone in its paragraph. */
  | { kind: "inline"; chartXml: string }
  /** A floating chart anchored to the marker's paragraph. */
  | { kind: "anchor"; chartXml: string }
  /** Two charts side by side in a grouped shape, inside `mc:AlternateContent`. */
  | { kind: "group"; chartXml: [string, string] };

const CX = 3657600; // 10.16 cm
const CY = 2286000; // 6.35 cm

/**
 * Replaces each `[[CHART:name]]` marker (a paragraph's text, or the start of
 * it) in a docx built by `buildDocx` with the named chart drawing.
 */
export async function withCharts(docx: Buffer, charts: Record<string, ChartPlacement>): Promise<Buffer> {
  const zip = await JSZip.loadAsync(docx);
  let documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";
  let rels = (await zip.file("word/_rels/document.xml.rels")?.async("string")) ?? "";
  let contentTypes = (await zip.file("[Content_Types].xml")?.async("string")) ?? "";
  let partNumber = 0;

  const addChartPart = (xml: string): string => {
    partNumber += 1;
    const relId = `rIdTestChart${partNumber}`;
    zip.file(`word/charts/chart${partNumber}.xml`, xml);
    // Like Word: the chart's data lives in a workbook outside the document.
    zip.file(
      `word/charts/_rels/chart${partNumber}.xml.rels`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject" Target="file:///C:/Dados/inventado.xlsx" TargetMode="External"/></Relationships>`,
    );
    rels = rels.replace(
      "</Relationships>",
      `<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="charts/chart${partNumber}.xml"/></Relationships>`,
    );
    contentTypes = contentTypes.replace(
      "</Types>",
      `<Override PartName="/word/charts/chart${partNumber}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>`,
    );
    return relId;
  };

  for (const [name, placement] of Object.entries(charts)) {
    const marker = new RegExp(`(<w:t(?:\\s[^>]*)?>)\\[\\[CHART:${name}\\]\\]`);
    if (!marker.test(documentXml)) throw new Error(`no marker for chart ${name}`);
    let drawing: string;
    if (placement.kind === "group") {
      const [left, right] = placement.chartXml.map(addChartPart);
      drawing = groupDrawing(left, right);
    } else {
      drawing = chartDrawing(addChartPart(placement.chartXml), placement.kind);
    }
    // The drawing goes in a run of its own, before the marker's run.
    documentXml = documentXml.replace(new RegExp(`<w:r>((?:(?!<w:r>)[\\s\\S])*?)<w:t(\\s[^>]*)?>\\[\\[CHART:${name}\\]\\]`), (_, runStart: string, tAttrs = "") => `<w:r>${drawing}</w:r><w:r>${runStart}<w:t${tAttrs}>`);
  }

  zip.file("word/document.xml", documentXml);
  zip.file("word/_rels/document.xml.rels", rels);
  zip.file("[Content_Types].xml", contentTypes);
  return zip.generateAsync({ type: "nodebuffer" });
}

const NS =
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

function chartGraphic(relId: string): string {
  return `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart r:id="${relId}"/></a:graphicData></a:graphic>`;
}

function chartDrawing(relId: string, kind: "inline" | "anchor"): string {
  if (kind === "inline") {
    return `<w:drawing><wp:inline ${NS}><wp:extent cx="${CX}" cy="${CY}"/><wp:docPr id="501" name="Gráfico 1"/><wp:cNvGraphicFramePr/>${chartGraphic(relId)}</wp:inline></w:drawing>`;
  }
  return (
    `<w:drawing><wp:anchor ${NS} distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="1" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">` +
    `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>381000</wp:posOffset></wp:positionV>` +
    `<wp:extent cx="${CX}" cy="${CY}"/><wp:wrapTopAndBottom/><wp:docPr id="502" name="Gráfico 2"/><wp:cNvGraphicFramePr/>${chartGraphic(relId)}</wp:anchor></w:drawing>`
  );
}

function groupDrawing(left: string, right: string): string {
  const frame = (relId: string, x: number) =>
    `<wpg:graphicFrame><wpg:cNvPr id="${600 + x}" name="Gráfico"/><wpg:cNvFrPr/><wpg:xfrm><a:off x="${x}" y="0"/><a:ext cx="${CX}" cy="${CY}"/></wpg:xfrm>${chartGraphic(relId)}</wpg:graphicFrame>`;
  return (
    `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice Requires="wpg">` +
    `<w:drawing><wp:anchor ${NS} xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="2" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">` +
    `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>` +
    // The group is drawn at half its children's coordinate size.
    `<wp:extent cx="${CX}" cy="${CY / 2}"/><wp:wrapTopAndBottom/><wp:docPr id="503" name="Agrupar 1"/><wp:cNvGraphicFramePr/>` +
    `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><wpg:wgp><wpg:cNvGrpSpPr/>` +
    `<wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${CX}" cy="${CY / 2}"/><a:chOff x="0" y="0"/><a:chExt cx="${CX * 2}" cy="${CY}"/></a:xfrm></wpg:grpSpPr>` +
    frame(left, 0) +
    frame(right, CX) +
    `</wpg:wgp></a:graphicData></a:graphic></wp:anchor></w:drawing>` +
    `</mc:Choice><mc:Fallback><w:pict/></mc:Fallback></mc:AlternateContent>`
  );
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
