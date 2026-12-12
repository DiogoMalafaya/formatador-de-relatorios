/**
 * Word charts → pictures, before mammoth sees the document (DIO-102).
 *
 * mammoth skips DrawingML charts (`<c:chart r:id=…>` in a `w:drawing`), so
 * they never reached the HTML. Here each chart is drawn from its cached data
 * (`chartXml.ts`, `renderChart.ts`) as an SVG part of the package, and the
 * drawing that held it is replaced by an ordinary inline picture of that
 * part. From then on a chart is an image like any other: mammoth converts
 * it, the image policy keeps or omits it (DIO-49), and `figures.ts` numbers
 * its caption.
 *
 * One *figure* is one Word drawing. A grouped shape (`wpg:wgp`) holding two
 * charts side by side stays one figure: its charts become pictures in the
 * same run, sized by their share of the group. A group lives inside an
 * `mc:AlternateContent` whose fallback is a VML picture mammoth would read
 * instead, so the whole alternate content is replaced.
 *
 * The picture's alt text carries `lauda-chart:<figure>` so `parseDocx.ts`
 * can tell chart pictures apart and keep a figure's charts together
 * (`placeCharts.ts`). A chart type we can't draw is reported, never dropped
 * silently.
 *
 * Floating pictures (`wp:anchor`) have the same problem as floating charts:
 * mammoth puts them inside the paragraph they're anchored to. Their alt text
 * gets a `lauda-float:<figure>|` prefix (the original alt text after the
 * bar), so they're placed the same way. Inline pictures are left alone.
 */

import JSZip from "jszip";
import { escapeHtml } from "../../html.ts";
import { element, parseChartXml, parseThemeColors } from "./chartXml.ts";
import { chartTextRenderer } from "./chartText.ts";
import { renderChartSvg } from "./renderChart.ts";

export const CHART_ALT_PREFIX = "lauda-chart:";
export const FLOAT_ALT_PREFIX = "lauda-float:";

/**
 * What a marked picture's alt text means: the figure it belongs to (a
 * `data-lauda-figure` value) and the alt text to emit. Undefined for an
 * ordinary picture.
 */
export function figureFromAltText(altText: string | undefined): { figure: string; alt: string } | undefined {
  if (altText?.startsWith(CHART_ALT_PREFIX)) return { figure: `c${altText.slice(CHART_ALT_PREFIX.length)}`, alt: "Gráfico" };
  if (altText?.startsWith(FLOAT_ALT_PREFIX)) {
    const rest = altText.slice(FLOAT_ALT_PREFIX.length);
    const bar = rest.indexOf("|");
    return { figure: `f${bar < 0 ? rest : rest.slice(0, bar)}`, alt: bar < 0 ? "" : rest.slice(bar + 1) };
  }
  return undefined;
}

const EMU_PER_POINT = 12700;
/** Word's default chart size (15.24 × 7.62 cm), for a drawing without an extent. */
const DEFAULT_SIZE_EMU = { cx: 5486400, cy: 3200400 };

export interface ChartConversion {
  /** The package with charts replaced by pictures; the input buffer itself when it had no charts. */
  buffer: Buffer;
  /** Charts drawn. */
  chartCount: number;
  /** pt-PT descriptions of charts that could not be drawn, for `unsupportedStructures`. */
  unsupported: string[];
}

interface ChartRef {
  relId: string;
  widthEmu: number;
  heightEmu: number;
}

interface Container {
  start: number;
  end: number;
  charts: ChartRef[];
  /** Other content in the replaced alternate content (text boxes, pictures) to keep after the charts. */
  keep?: string;
}

export async function convertDocxCharts(docx: Buffer): Promise<ChartConversion> {
  const none: ChartConversion = { buffer: docx, chartCount: 0, unsupported: [] };
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(docx);
  } catch {
    return none;
  }
  const documentXml = await zip.file("word/document.xml")?.async("string");
  const relsXml = await zip.file("word/_rels/document.xml.rels")?.async("string");
  if (!documentXml || !relsXml) return none;
  const hasCharts = /<c:chart\b/.test(documentXml);
  if (!hasCharts && !/<wp:anchor\b/.test(documentXml)) return none;

  const targets = relationshipTargets(relsXml);
  const theme = parseThemeColors(await zip.file("word/theme/theme1.xml")?.async("string"));
  const text = chartTextRenderer();
  const containers = hasCharts ? findChartContainers(documentXml) : [];

  let chartCount = 0;
  const unsupported: string[] = [];
  const newRels: string[] = [];
  const replacements: string[] = [];

  for (const [figure, container] of containers.entries()) {
    const drawings: string[] = [];
    for (const chart of container.charts) {
      const target = targets.get(chart.relId);
      const chartXml = target ? await zip.file(target)?.async("string") : undefined;
      if (!chartXml) {
        unsupported.push("1 gráfico do Word sem dados guardados no documento (não incluído)");
        continue;
      }
      const parsed = parseChartXml(chartXml, theme);
      if (!parsed.ok) {
        unsupported.push(`1 gráfico do Word do tipo «${parsed.unsupportedType}», que ainda não sabemos desenhar (não incluído)`);
        continue;
      }
      chartCount += 1;
      const svg = renderChartSvg(parsed.chart, chart.widthEmu / EMU_PER_POINT, chart.heightEmu / EMU_PER_POINT, text, theme);
      const name = `lauda-chart-${chartCount}.svg`;
      const relId = `rIdLaudaChart${chartCount}`;
      zip.file(`word/media/${name}`, svg);
      newRels.push(
        `<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${name}"/>`,
      );
      drawings.push(pictureDrawing(relId, chart, figure, chartCount));
    }
    replacements.push(drawings.join("") + (container.keep ?? ""));
  }

  // Splice from the end so earlier offsets stay valid.
  let out = documentXml;
  for (let i = containers.length - 1; i >= 0; i -= 1) {
    const { start, end } = containers[i];
    out = out.slice(0, start) + replacements[i] + out.slice(end);
  }
  const floats = markFloatingPictures(out);
  if (containers.length === 0 && floats.count === 0) return none;
  zip.file("word/document.xml", floats.xml);
  if (newRels.length > 0) {
    zip.file("word/_rels/document.xml.rels", relsXml.replace("</Relationships>", `${newRels.join("")}</Relationships>`));
    const contentTypes = await zip.file("[Content_Types].xml")?.async("string");
    if (contentTypes && !/Extension="svg"/i.test(contentTypes)) {
      zip.file(
        "[Content_Types].xml",
        contentTypes.replace("</Types>", `<Default Extension="svg" ContentType="image/svg+xml"/></Types>`),
      );
    }
  }

  const buffer = await zip.generateAsync({ type: "nodebuffer" });
  return { buffer, chartCount, unsupported: summarise(unsupported) };
}

/** Collapses repeated descriptions: "3 gráficos do Word do tipo «linhas» …". */
function summarise(messages: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const message of messages) counts.set(message, (counts.get(message) ?? 0) + 1);
  return [...counts].map(([message, count]) =>
    count === 1 ? message : message.replace(/^1 gráfico do Word/, `${count} gráficos do Word`).replace("(não incluído)", "(não incluídos)"),
  );
}

/* ----------------------------- finding the charts ----------------------------- */

/**
 * Each Word drawing holding a chart, in document order: the `w:drawing`
 * itself, or the outermost `mc:AlternateContent` around it.
 */
export function findChartContainers(documentXml: string): Container[] {
  const containers: Container[] = [];
  const drawingPattern = /<w:drawing>[\s\S]*?<\/w:drawing>/g;
  let match: RegExpExecArray | null;
  while ((match = drawingPattern.exec(documentXml)) !== null) {
    const drawing = match[0];
    if (!/<c:chart\b/.test(drawing)) continue;
    const alternate = enclosingAlternateContent(documentXml, match.index);
    if (alternate) {
      const previous = containers[containers.length - 1];
      if (previous && previous.start === alternate.start) {
        previous.charts.push(...chartsOf(drawing));
        continue;
      }
      const whole = documentXml.slice(alternate.start, alternate.end);
      containers.push({ ...alternate, charts: chartsOf(drawing), keep: keptContent(whole) });
      drawingPattern.lastIndex = Math.max(drawingPattern.lastIndex, alternate.end);
      continue;
    }
    containers.push({ start: match.index, end: match.index + drawing.length, charts: chartsOf(drawing) });
  }
  return containers.filter((container) => container.charts.length > 0);
}

/** The outermost `mc:AlternateContent` containing `position`, if any. */
function enclosingAlternateContent(xml: string, position: number): { start: number; end: number } | undefined {
  const token = /<(\/?)mc:AlternateContent\b[^>]*>/g;
  const stack: number[] = [];
  let outermost: { start: number; end: number } | undefined;
  let match: RegExpExecArray | null;
  while ((match = token.exec(xml)) !== null) {
    if (match[1] !== "/") {
      stack.push(match.index);
      continue;
    }
    const start = stack.pop();
    if (start === undefined) continue;
    const end = match.index + match[0].length;
    if (start < position && position < end && stack.length === 0) {
      outermost = { start, end };
      break;
    }
    if (start > position) break;
  }
  return outermost;
}

/** Text boxes in a replaced alternate content keep their text (mammoth reads the fallback). */
function keptContent(alternate: string): string | undefined {
  const choice = element(alternate, "mc:Choice") ?? "";
  if (!/<w:txbxContent\b|<pic:pic\b/.test(choice)) return undefined;
  const fallback = element(alternate, "mc:Fallback");
  if (!fallback) return undefined;
  return `<mc:AlternateContent><mc:Choice Requires="lauda-none"/><mc:Fallback>${fallback}</mc:Fallback></mc:AlternateContent>`;
}

/** Each chart of a drawing with its size: the drawing's extent, or its share of a group. */
function chartsOf(drawing: string): ChartRef[] {
  const extent = /<wp:extent\s+cx="(\d+)"\s+cy="(\d+)"/.exec(drawing);
  const drawingCx = extent ? Number(extent[1]) : DEFAULT_SIZE_EMU.cx;
  const drawingCy = extent ? Number(extent[2]) : DEFAULT_SIZE_EMU.cy;
  const group = element(drawing, "wpg:wgp");
  if (group === undefined) {
    const relId = /<c:chart\b[^>]*\br:id="([^"]+)"/.exec(drawing)?.[1];
    return relId ? [{ relId, widthEmu: drawingCx, heightEmu: drawingCy }] : [];
  }
  // A group maps its children's coordinate space (chExt) onto its extent.
  const groupXfrm = element(element(group, "wpg:grpSpPr") ?? "", "a:xfrm") ?? "";
  const chExt = /<a:chExt\s+cx="(\d+)"\s+cy="(\d+)"/.exec(groupXfrm);
  const scaleX = chExt && Number(chExt[1]) > 0 ? drawingCx / Number(chExt[1]) : 1;
  const scaleY = chExt && Number(chExt[2]) > 0 ? drawingCy / Number(chExt[2]) : 1;
  const charts: ChartRef[] = [];
  for (const frame of group.matchAll(/<wpg:graphicFrame>([\s\S]*?)<\/wpg:graphicFrame>/g)) {
    const relId = /<c:chart\b[^>]*\br:id="([^"]+)"/.exec(frame[1])?.[1];
    if (!relId) continue;
    const ext = /<a:ext\s+cx="(\d+)"\s+cy="(\d+)"/.exec(element(frame[1], "wpg:xfrm") ?? "");
    charts.push({
      relId,
      widthEmu: ext ? Number(ext[1]) * scaleX : drawingCx,
      heightEmu: ext ? Number(ext[2]) * scaleY : drawingCy,
    });
  }
  return charts;
}

function relationshipTargets(relsXml: string): Map<string, string> {
  const targets = new Map<string, string>();
  for (const match of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(match[0])?.[1];
    const target = /\bTarget="([^"]+)"/.exec(match[0])?.[1];
    if (!id || !target || /TargetMode="External"/.test(match[0])) continue;
    targets.set(id, target.startsWith("/") ? target.slice(1) : `word/${target.replace(/^\.\//, "")}`);
  }
  return targets;
}

/* ------------------------------ floating pictures ------------------------------ */

/** Prefixes the alt text of every floating picture outside a text box (see the module comment). */
export function markFloatingPictures(documentXml: string): { xml: string; count: number } {
  let count = 0;
  const xml = documentXml.replace(/<w:drawing>[\s\S]*?<\/w:drawing>/g, (drawing) => {
    if (!/<wp:anchor\b/.test(drawing) || !/<pic:pic\b/.test(drawing)) return drawing;
    if (/<c:chart\b|<w:txbxContent\b|<wpg:wgp\b|<wpc:wpc\b/.test(drawing)) return drawing;
    count += 1;
    return drawing.replace(/<wp:docPr\b([^>]*?)(\/?)>/, (_, attrs: string, slash: string) => {
      const descr = /\sdescr="([^"]*)"/.exec(attrs);
      const original = descr?.[1] ?? /\stitle="([^"]*)"/.exec(attrs)?.[1] ?? "";
      const marked = ` descr="${FLOAT_ALT_PREFIX}${count}|${original}"`;
      const rest = descr ? attrs.replace(descr[0], marked) : `${attrs}${marked}`;
      return `<wp:docPr${rest}${slash}>`;
    });
  });
  return { xml, count };
}

/* ------------------------------ the replacement ------------------------------ */

function pictureDrawing(relId: string, chart: ChartRef, figure: number, id: number): string {
  const cx = Math.round(chart.widthEmu);
  const cy = Math.round(chart.heightEmu);
  const alt = escapeHtml(`${CHART_ALT_PREFIX}${figure}`);
  return (
    `<w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0">` +
    `<wp:extent cx="${cx}" cy="${cy}"/>` +
    `<wp:docPr id="${900000 + id}" name="Lauda chart ${id}" descr="${alt}"/>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
    `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:nvPicPr><pic:cNvPr id="${900000 + id}" name="Lauda chart ${id}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${relId}"/></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"/></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`
  );
}
