/**
 * Word chart parts (`word/charts/chartN.xml`, DrawingML charts) → a small
 * chart model (DIO-102).
 *
 * mammoth does not convert charts, so they used to vanish from the PDF. A
 * chart part carries a cache of its data (`c:strCache` / `c:numCache`) next
 * to the formula that points at the linked workbook, which is usually an
 * absolute path on the author's machine. We only ever read the cache.
 *
 * The parser is a tag scan like the rest of the .docx handling (see
 * `images.ts`): chart parts are machine-written and regular, and only a
 * handful of elements matter. Bar (incl. 3-D, drawn flat), pie (incl. 3-D)
 * and doughnut charts are supported; anything else is reported as
 * unsupported with its type, so it never disappears silently.
 *
 * PRIVACY: chart data is the student's content. Nothing here logs it.
 */

export type ChartKind = "bar" | "pie" | "doughnut";

export interface ChartSeries {
  name: string;
  /** One per category; `null` for a gap. */
  values: (number | null)[];
  /** Series fill (`#rrggbb`), `"none"` for no fill, undefined for the palette's. */
  color?: string;
  /** Per-point fills (`c:dPt`), indexed like `values`. */
  pointColors: (string | undefined)[];
  /** Excel number format of the values (`c:formatCode`), e.g. `0.0%`. */
  formatCode?: string;
  labels: DataLabels;
}

export interface DataLabels {
  showValue: boolean;
  showPercent: boolean;
  showCategory: boolean;
  /** A label number format that overrides the series' (`c:dLbls/c:numFmt`). */
  formatCode?: string;
}

export interface ChartModel {
  kind: ChartKind;
  title?: string;
  /** Bar charts: `col` = vertical bars, `bar` = horizontal. */
  barDirection: "col" | "bar";
  grouping: "clustered" | "stacked" | "percentStacked";
  categories: string[];
  series: ChartSeries[];
  /** Colour by point rather than by series (always true for pies). */
  varyColors: boolean;
  /** Bar charts, in percent of a bar's width. */
  gapWidth: number;
  overlap: number;
  /** Doughnut hole, in percent of the radius. */
  holeSize: number;
  /** Degrees clockwise from 12 o'clock. */
  firstSliceAngle: number;
  legend?: "r" | "l" | "t" | "b" | "tr";
  /** Categories run from the far end (`c:orientation val="maxMin"` on the category axis). */
  categoriesReversed: boolean;
  valueAxis: {
    visible: boolean;
    gridlines: boolean;
    min?: number;
    max?: number;
    majorUnit?: number;
    formatCode?: string;
  };
  categoryAxisVisible: boolean;
  /** Base text size in points (`a:defRPr sz` on the chart space), default 10. */
  fontSizePt: number;
  titleFontSizePt: number;
  /** Text sizes of the axis labels, legend and data labels, where the chart sets them. */
  axisFontSizePt: number;
  legendFontSizePt: number;
  labelFontSizePt: number;
}

export type ChartParseResult = { ok: true; chart: ChartModel } | { ok: false; unsupportedType: string };

/** Theme accents, `accent1` … `accent6`, plus `dk1/lt1/dk2/lt2` for text and lines. */
export type ThemeColors = Readonly<Record<string, string>>;

/** Office 2013+ default theme, used when the document has no theme part. */
export const DEFAULT_THEME_COLORS: ThemeColors = {
  dk1: "#000000",
  lt1: "#FFFFFF",
  dk2: "#44546A",
  lt2: "#E7E6E6",
  accent1: "#4472C4",
  accent2: "#ED7D31",
  accent3: "#A5A5A5",
  accent4: "#FFC000",
  accent5: "#5B9BD5",
  accent6: "#70AD47",
};

/** Portuguese names for the chart types we can't draw yet, for the warning. */
const UNSUPPORTED_TYPE_NAMES_PT: Readonly<Record<string, string>> = {
  lineChart: "linhas",
  line3DChart: "linhas 3D",
  areaChart: "área",
  area3DChart: "área 3D",
  scatterChart: "dispersão",
  bubbleChart: "bolhas",
  radarChart: "radar",
  stockChart: "cotações",
  surfaceChart: "superfície",
  surface3DChart: "superfície 3D",
  ofPieChart: "circular de circular",
};

const SUPPORTED_TYPES: Readonly<Record<string, ChartKind>> = {
  barChart: "bar",
  bar3DChart: "bar",
  pieChart: "pie",
  pie3DChart: "pie",
  doughnutChart: "doughnut",
};

export function parseChartXml(xml: string, theme: ThemeColors = DEFAULT_THEME_COLORS): ChartParseResult {
  const chart = element(xml, "c:chart") ?? "";
  const plotArea = element(chart, "c:plotArea");
  if (!plotArea) return { ok: false, unsupportedType: "desconhecido" };

  const typeNames = [...plotArea.matchAll(/<c:(\w+Chart)>/g)].map((match) => match[1]);
  const distinct = [...new Set(typeNames)];
  if (distinct.length !== 1) {
    return { ok: false, unsupportedType: distinct.length === 0 ? "desconhecido" : "combinado" };
  }
  const typeName = distinct[0];
  const kind = SUPPORTED_TYPES[typeName];
  if (!kind) return { ok: false, unsupportedType: UNSUPPORTED_TYPE_NAMES_PT[typeName] ?? typeName };

  const group = element(plotArea, `c:${typeName}`) ?? "";
  const groupLevel = withoutChildren(group, ["c:ser"]);
  const groupLabels = parseDataLabels(element(groupLevel, "c:dLbls"));

  const seriesXml = [...group.matchAll(/<c:ser>([\s\S]*?)<\/c:ser>/g)].map((match) => match[1]);
  const parsedSeries = seriesXml.map((ser) => parseSeries(ser, theme, groupLabels));
  const categories = longestCategories(seriesXml);
  const length = Math.max(categories.length, ...parsedSeries.map((series) => series.values.length), 0);
  const series = parsedSeries.map((s) => ({
    ...s,
    values: padTo(s.values, length, null),
    pointColors: padTo(s.pointColors, length, undefined),
  }));

  const catAx = element(plotArea, "c:catAx") ?? element(plotArea, "c:dateAx") ?? "";
  const valAx = element(plotArea, "c:valAx") ?? "";
  const valScaling = element(valAx, "c:scaling") ?? "";

  const baseSize = fontSize(withoutChildren(xml, ["c:chart"])) ?? 10;
  const titleXml = element(chart, "c:title");

  return {
    ok: true,
    chart: {
      kind,
      title: titleXml !== undefined ? titleText(titleXml, series) : undefined,
      barDirection: attr(group, "c:barDir") === "bar" ? "bar" : "col",
      grouping: barGrouping(attr(group, "c:grouping")),
      categories: padTo(categories, length, ""),
      series,
      varyColors: kind !== "bar" || attr(groupLevel, "c:varyColors") === "1",
      gapWidth: numberAttr(groupLevel, "c:gapWidth") ?? 150,
      overlap: numberAttr(groupLevel, "c:overlap") ?? (attr(group, "c:grouping")?.includes("tacked") ? 100 : 0),
      holeSize: numberAttr(groupLevel, "c:holeSize") ?? 50,
      firstSliceAngle: numberAttr(groupLevel, "c:firstSliceAng") ?? 0,
      legend: element(chart, "c:legend") !== undefined ? legendPosition(element(chart, "c:legend") ?? "") : undefined,
      categoriesReversed: attr(element(catAx, "c:scaling") ?? "", "c:orientation") === "maxMin",
      valueAxis: {
        visible: valAx.length > 0 && attr(valAx, "c:delete") !== "1",
        gridlines: /<c:majorGridlines\b/.test(valAx),
        min: numberAttr(valScaling, "c:min"),
        max: numberAttr(valScaling, "c:max"),
        majorUnit: numberAttr(valAx, "c:majorUnit"),
        formatCode: /<c:numFmt\b[^>]*\bformatCode="([^"]*)"/.exec(valAx)?.[1],
      },
      categoryAxisVisible: catAx.length > 0 && attr(catAx, "c:delete") !== "1",
      fontSizePt: baseSize,
      titleFontSizePt: (titleXml ? fontSize(titleXml) : undefined) ?? Math.round(baseSize * 1.4),
      axisFontSizePt: fontSize(element(catAx, "c:txPr") ?? element(valAx, "c:txPr") ?? "") ?? baseSize,
      legendFontSizePt: fontSize(element(element(chart, "c:legend") ?? "", "c:txPr") ?? "") ?? baseSize,
      labelFontSizePt:
        fontSize(element(element(seriesXml[0] ?? "", "c:dLbls") ?? element(groupLevel, "c:dLbls") ?? "", "c:txPr") ?? "") ??
        baseSize,
    },
  };
}

/* --------------------------------- series --------------------------------- */

function parseSeries(ser: string, theme: ThemeColors, groupLabels: DataLabels): Omit<ChartSeries, "values" | "pointColors"> & {
  values: (number | null)[];
  pointColors: (string | undefined)[];
} {
  const own = withoutChildren(ser, ["c:dPt", "c:dLbls", "c:tx", "c:cat", "c:val", "c:trendline", "c:errBars"]);
  const pointColors: (string | undefined)[] = [];
  for (const match of ser.matchAll(/<c:dPt>([\s\S]*?)<\/c:dPt>/g)) {
    const idx = numberAttr(match[1], "c:idx");
    const color = fillColor(element(match[1], "c:spPr"), theme);
    if (idx !== undefined && color) pointColors[idx] = color;
  }
  const valXml = element(ser, "c:val") ?? element(ser, "c:yVal") ?? "";
  const seriesLabelsXml = element(ser, "c:dLbls");
  return {
    name: seriesName(element(ser, "c:tx")),
    values: cachedPoints(valXml).map((value) => {
      if (value === undefined || value.trim() === "") return null;
      const number = Number(value);
      return Number.isFinite(number) ? number : null;
    }),
    color: fillColor(element(own, "c:spPr"), theme),
    pointColors,
    formatCode: /<c:formatCode>([^<]*)<\/c:formatCode>/.exec(valXml)?.[1],
    labels: seriesLabelsXml !== undefined ? parseDataLabels(seriesLabelsXml) : groupLabels,
  };
}

function seriesName(tx: string | undefined): string {
  if (!tx) return "";
  const cached = cachedPoints(tx);
  if (cached.length > 0) return decodeXml(cached.filter((v) => v !== undefined).join(" "));
  const direct = /<c:v>([^<]*)<\/c:v>/.exec(tx)?.[1];
  return direct ? decodeXml(direct) : "";
}

function longestCategories(seriesXml: readonly string[]): string[] {
  let best: string[] = [];
  for (const ser of seriesXml) {
    const cat = element(ser, "c:cat") ?? element(ser, "c:xVal");
    if (!cat) continue;
    // A multi-level category axis: the innermost level is the one beside the bars.
    const level = element(cat, "c:lvl") ?? cat;
    const values = cachedPoints(level).map((value) => decodeXml(value ?? ""));
    if (values.length > best.length) best = values;
  }
  return best;
}

/** `c:pt idx="n"` values of a cache, placed at their index; missing points are undefined. */
function cachedPoints(xml: string): (string | undefined)[] {
  const points: (string | undefined)[] = [];
  const count = numberAttr(xml, "c:ptCount");
  if (count !== undefined) points.length = count;
  for (const match of xml.matchAll(/<c:pt\b[^>]*\bidx="(\d+)"[^>]*>[\s\S]*?<c:v>([^<]*)<\/c:v>[\s\S]*?<\/c:pt>/g)) {
    points[Number(match[1])] = match[2];
  }
  return Array.from(points, (value) => value);
}

function parseDataLabels(xml: string | undefined): DataLabels {
  if (!xml) return { showValue: false, showPercent: false, showCategory: false };
  // Individual `c:dLbl` overrides (one point's label moved or hidden) are ignored.
  const own = withoutChildren(xml, ["c:dLbl"]);
  if (attr(own, "c:delete") === "1") return { showValue: false, showPercent: false, showCategory: false };
  return {
    showValue: attr(own, "c:showVal") === "1",
    showPercent: attr(own, "c:showPercent") === "1",
    showCategory: attr(own, "c:showCatName") === "1",
    formatCode: /<c:numFmt\b[^>]*\bformatCode="([^"]*)"[^>]*\bsourceLinked="0"/.exec(own)?.[1],
  };
}

function titleText(titleXml: string, series: readonly ChartSeries[]): string | undefined {
  const runs = [...titleXml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((match) => decodeXml(match[1]));
  if (runs.length > 0) return runs.join("").replace(/\s+/g, " ").trim() || undefined;
  const cached = cachedPoints(element(titleXml, "c:tx") ?? "");
  if (cached.length > 0) return decodeXml(cached.join(" ")).trim() || undefined;
  // An automatic title: Word shows the series name of a one-series chart.
  return series.length === 1 && series[0].name ? series[0].name : undefined;
}

/* --------------------------------- colours --------------------------------- */

/** The solid fill of an `spPr`, resolved to `#rrggbb`; `"none"` for `a:noFill`. */
export function fillColor(spPr: string | undefined, theme: ThemeColors): string | undefined {
  if (!spPr) return undefined;
  const ownFill = withoutChildren(spPr, ["a:ln", "a:effectLst", "a:scene3d", "a:sp3d"]);
  if (/<a:noFill\s*\/>/.test(ownFill) && !/<a:(solidFill|gradFill|pattFill)\b/.test(ownFill)) return "none";
  const solid = element(ownFill, "a:solidFill");
  if (solid !== undefined) return resolveColor(solid, theme);
  // A gradient: its first stop is close enough.
  const gradient = element(ownFill, "a:gradFill");
  if (gradient !== undefined) return resolveColor(gradient, theme);
  return undefined;
}

export function resolveColor(xml: string, theme: ThemeColors): string | undefined {
  const match = /<a:(srgbClr|schemeClr|sysClr|prstClr)\b([^>]*?)(\/>|>([\s\S]*?)<\/a:\1>)/.exec(xml);
  if (!match) return undefined;
  const [, kind, attrs, , body = ""] = match;
  let base: string | undefined;
  if (kind === "srgbClr") base = `#${/\bval="([0-9A-Fa-f]{6})"/.exec(attrs)?.[1] ?? "000000"}`;
  else if (kind === "sysClr") base = `#${/\blastClr="([0-9A-Fa-f]{6})"/.exec(attrs)?.[1] ?? "000000"}`;
  else if (kind === "prstClr") base = PRESET_COLORS[/\bval="(\w+)"/.exec(attrs)?.[1] ?? ""] ?? "#000000";
  else {
    const name = /\bval="(\w+)"/.exec(attrs)?.[1] ?? "";
    const alias: Record<string, string> = { tx1: "dk1", bg1: "lt1", tx2: "dk2", bg2: "lt2" };
    base = theme[alias[name] ?? name] ?? DEFAULT_THEME_COLORS[alias[name] ?? name];
  }
  if (!base) return undefined;
  const lumMod = numberValue(body, "a:lumMod");
  const lumOff = numberValue(body, "a:lumOff");
  const shade = numberValue(body, "a:shade");
  const tint = numberValue(body, "a:tint");
  let color = base.toUpperCase();
  if (lumMod !== undefined || lumOff !== undefined) color = adjustLuminance(color, (lumMod ?? 100000) / 100000, (lumOff ?? 0) / 100000);
  if (shade !== undefined) color = mix(color, "#000000", 1 - shade / 100000);
  if (tint !== undefined) color = mix(color, "#FFFFFF", 1 - tint / 100000);
  return color;
}

const PRESET_COLORS: Readonly<Record<string, string>> = {
  black: "#000000",
  white: "#FFFFFF",
  red: "#FF0000",
  green: "#008000",
  blue: "#0000FF",
  yellow: "#FFFF00",
  gray: "#808080",
  grey: "#808080",
  orange: "#FFA500",
};

/**
 * Colour of the i-th series (or point, for a pie) with no fill of its own:
 * Office cycles the six accents, then repeats them darker, then lighter.
 */
export function paletteColor(index: number, theme: ThemeColors): string {
  const accent = theme[`accent${(index % 6) + 1}`] ?? DEFAULT_THEME_COLORS[`accent${(index % 6) + 1}`];
  const round = Math.floor(index / 6) % 4;
  if (round === 0) return accent.toUpperCase();
  if (round === 1) return adjustLuminance(accent, 0.6, 0);
  if (round === 2) return adjustLuminance(accent, 0.8, 0.2);
  return adjustLuminance(accent, 0.8, 0);
}

/** Reads the six accents and the dark/light colours from `word/theme/theme1.xml`. */
export function parseThemeColors(themeXml: string | undefined): ThemeColors {
  if (!themeXml) return DEFAULT_THEME_COLORS;
  const scheme = element(themeXml, "a:clrScheme");
  if (!scheme) return DEFAULT_THEME_COLORS;
  const colors: Record<string, string> = { ...DEFAULT_THEME_COLORS };
  for (const name of Object.keys(DEFAULT_THEME_COLORS)) {
    const xml = element(scheme, `a:${name}`);
    const color = xml ? resolveColor(xml, DEFAULT_THEME_COLORS) : undefined;
    if (color) colors[name] = color;
  }
  return colors;
}

function adjustLuminance(hex: string, mod: number, off: number): string {
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  return rgbToHex(hslToRgb([h, s, Math.min(1, Math.max(0, l * mod + off))]));
}

function mix(hex: string, other: string, amount: number): string {
  const a = hexToRgb(hex);
  const b = hexToRgb(other);
  return rgbToHex([0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * amount) as [number, number, number]);
}

export function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function rgbToHex(rgb: readonly number[]): string {
  return `#${rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

function rgbToHsl([r, g, b]: readonly number[]): [number, number, number] {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb([h, s, l]: readonly number[]): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [channel(h + 1 / 3) * 255, channel(h) * 255, channel(h - 1 / 3) * 255];
}

/* --------------------------------- helpers --------------------------------- */

function barGrouping(value: string | undefined): ChartModel["grouping"] {
  if (value === "stacked") return "stacked";
  if (value === "percentStacked") return "percentStacked";
  return "clustered";
}

function legendPosition(legend: string): ChartModel["legend"] {
  const position = attr(legend, "c:legendPos");
  return position === "l" || position === "t" || position === "b" || position === "tr" ? position : "r";
}

function fontSize(xml: string): number | undefined {
  const size = /<a:defRPr\b[^>]*\bsz="(\d+)"/.exec(xml)?.[1];
  return size ? Number(size) / 100 : undefined;
}

/**
 * The first `<tag>…</tag>` (or `<tag/>`) and its contents, nesting-aware.
 * Returns the inner XML, `""` for a self-closed element, undefined if absent.
 */
export function element(xml: string, tag: string): string | undefined {
  const open = new RegExp(`<${tag}(?=[\\s/>])[^>]*?(/?)>`, "g");
  const first = open.exec(xml);
  if (!first) return undefined;
  if (first[1] === "/") return "";
  const start = open.lastIndex;
  const token = new RegExp(`<(/?)${tag}(?=[\\s/>])[^>]*?(/?)>`, "g");
  token.lastIndex = start;
  let depth = 1;
  let match: RegExpExecArray | null;
  while ((match = token.exec(xml)) !== null) {
    if (match[1] === "/") depth -= 1;
    else if (match[2] !== "/") depth += 1;
    if (depth === 0) return xml.slice(start, match.index);
  }
  return xml.slice(start);
}

/** The XML with every `<tag>…</tag>` of the given tags removed (nesting-aware for each). */
export function withoutChildren(xml: string, tags: readonly string[]): string {
  let out = xml;
  for (const tag of tags) {
    let guard = 0;
    for (;;) {
      const open = new RegExp(`<${tag}(?=[\\s/>])[^>]*?(/?)>`).exec(out);
      if (!open || guard++ > 10000) break;
      if (open[1] === "/") {
        out = out.slice(0, open.index) + out.slice(open.index + open[0].length);
        continue;
      }
      const inner = element(out.slice(open.index), tag) ?? "";
      const closeLength = `</${tag}>`.length;
      out = out.slice(0, open.index) + out.slice(open.index + open[0].length + inner.length + closeLength);
    }
  }
  return out;
}

function attr(xml: string, tag: string): string | undefined {
  return new RegExp(`<${tag}\\b[^>]*?\\bval="([^"]*)"`).exec(xml)?.[1];
}

function numberAttr(xml: string, tag: string): number | undefined {
  const value = attr(xml, tag);
  if (value === undefined) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function numberValue(xml: string, tag: string): number | undefined {
  return numberAttr(xml, tag);
}

function padTo<T>(values: readonly T[], length: number, fill: T): T[] {
  const out = Array.from({ length }, (_, i) => (i < values.length && values[i] !== undefined ? values[i] : fill));
  return out;
}

export function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, "&");
}
