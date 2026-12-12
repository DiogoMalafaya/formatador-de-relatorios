/**
 * Chart model → SVG (DIO-102).
 *
 * Draws a Word bar, pie or doughnut chart from its cached data, close to
 * Word's default look: title on top, legend where the chart puts it, data
 * labels where the chart shows them. Not a pixel copy of Word's styling
 * (out of scope); the point is that the data, its labels and its colours
 * reach the PDF.
 *
 * Pure: no I/O apart from the text renderer handed in. Sizes are in points
 * and the SVG's user units are points too.
 */

import type { ChartModel, ChartSeries, ThemeColors } from "./chartXml.ts";
import { DEFAULT_THEME_COLORS, hexToRgb, paletteColor } from "./chartXml.ts";
import type { ChartTextRenderer, TextAnchor } from "./chartText.ts";
import { formatChartNumber } from "./numberFormat.ts";

const TEXT_COLOR = "#595959";
const AXIS_COLOR = "#BFBFBF";
const GRID_COLOR = "#D9D9D9";
const LEADER_COLOR = "#A6A6A6";
const PADDING = 6;
const LINE_HEIGHT = 1.2;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Sizes {
  axis: number;
  legend: number;
  label: number;
}

interface LegendEntry {
  label: string;
  color: string;
}

export function renderChartSvg(
  chart: ChartModel,
  widthPt: number,
  heightPt: number,
  text: ChartTextRenderer,
  theme: ThemeColors = DEFAULT_THEME_COLORS,
): string {
  const width = Math.max(40, widthPt);
  const height = Math.max(30, heightPt);
  const ctx = new Canvas(text);
  ctx.rect(0, 0, width, height, "#FFFFFF");

  let area: Box = { x: PADDING, y: PADDING, width: width - 2 * PADDING, height: height - 2 * PADDING };

  if (chart.title) {
    const size = Math.min(chart.titleFontSizePt, Math.max(8, height / 8));
    const lines = wrap(text, chart.title, size, area.width, 2);
    lines.forEach((line, i) => ctx.text(line, width / 2, area.y + size * (0.9 + i * LINE_HEIGHT), size, "middle"));
    const used = size * LINE_HEIGHT * lines.length + 4;
    area = { ...area, y: area.y + used, height: area.height - used };
  }

  const sizes: Sizes = {
    axis: fitFontSize(chart.axisFontSizePt, width, height),
    legend: fitFontSize(chart.legendFontSizePt, width, height),
    label: fitFontSize(chart.labelFontSizePt, width, height),
  };
  const entries = legendEntries(chart, theme);
  if (chart.legend && entries.length > 0) area = drawLegend(ctx, chart.legend, entries, area, sizes.legend);

  if (area.width > 10 && area.height > 10) {
    if (chart.kind === "bar") drawBars(ctx, chart, area, sizes, theme);
    else drawPie(ctx, chart, area, sizes.label, theme);
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${r(width)}pt" height="${r(height)}pt" viewBox="0 0 ${r(width)} ${r(height)}">` +
    ctx.parts.join("") +
    `</svg>`
  );
}

/** Small charts in Word keep their 10 pt labels, which then crowd; scale down a little. */
function fitFontSize(base: number, width: number, height: number): number {
  const limit = Math.min(width, height) / 14;
  return Math.max(6, Math.min(base, limit));
}

/* --------------------------------- legend --------------------------------- */

function legendEntries(chart: ChartModel, theme: ThemeColors): LegendEntry[] {
  if (chart.kind !== "bar" || (chart.varyColors && chart.series.length === 1)) {
    const series = chart.series[0];
    if (!series) return [];
    return chart.categories.map((label, i) => ({ label, color: pointColor(chart, series, 0, i, theme) }));
  }
  return chart.series.map((series, i) => ({ label: series.name, color: seriesColor(series, i, theme) }));
}

function drawLegend(ctx: Canvas, position: NonNullable<ChartModel["legend"]>, entries: LegendEntry[], area: Box, size: number): Box {
  const swatch = size * 0.7;
  const gap = size * 0.4;
  const rowHeight = size * LINE_HEIGHT * 1.1;

  if (position === "r" || position === "l" || position === "tr") {
    const maxLabel = Math.min(area.width * 0.4, Math.max(...entries.map((e) => ctx.measure(e.label, size))));
    const legendWidth = swatch + gap + maxLabel + gap;
    const rows = entries.map((entry) => ({ ...entry, lines: wrap(ctx.textRenderer, entry.label, size, maxLabel, 2) }));
    const totalHeight = rows.reduce((sum, row) => sum + rowHeight * row.lines.length, 0);
    const left = position === "l" ? area.x : area.x + area.width - legendWidth + gap;
    let y = area.y + Math.max(0, (area.height - totalHeight) / 2);
    for (const row of rows) {
      ctx.rect(left, y + (rowHeight - swatch) / 2, swatch, swatch, row.color);
      row.lines.forEach((line, i) => ctx.text(line, left + swatch + gap, y + rowHeight * i + rowHeight * 0.72, size, "start"));
      y += rowHeight * row.lines.length;
    }
    return position === "l"
      ? { ...area, x: area.x + legendWidth, width: area.width - legendWidth }
      : { ...area, width: area.width - legendWidth };
  }

  // Top or bottom: entries flow in centred rows.
  const items = entries.map((entry) => {
    const label = truncate(ctx.textRenderer, entry.label, size, area.width - swatch - gap);
    return { ...entry, label, width: swatch + gap + ctx.measure(label, size) + size };
  });
  const rows: (typeof items)[] = [[]];
  let rowWidth = 0;
  for (const item of items) {
    if (rowWidth + item.width > area.width && rows[rows.length - 1].length > 0) {
      rows.push([]);
      rowWidth = 0;
    }
    rows[rows.length - 1].push(item);
    rowWidth += item.width;
  }
  const legendHeight = rows.length * rowHeight + 2;
  let y = position === "t" ? area.y : area.y + area.height - legendHeight + 2;
  for (const row of rows) {
    const total = row.reduce((sum, item) => sum + item.width, 0) - size;
    let x = area.x + (area.width - total) / 2;
    for (const item of row) {
      ctx.rect(x, y + (rowHeight - swatch) / 2, swatch, swatch, item.color);
      ctx.text(item.label, x + swatch + gap, y + rowHeight * 0.72, size, "start");
      x += item.width;
    }
    y += rowHeight;
  }
  return position === "t"
    ? { ...area, y: area.y + legendHeight, height: area.height - legendHeight }
    : { ...area, height: area.height - legendHeight };
}

/* ---------------------------------- bars ---------------------------------- */

function drawBars(ctx: Canvas, chart: ChartModel, area: Box, sizes: Sizes, theme: ThemeColors): void {
  const size = sizes.axis;
  const categories = chart.categories.map((_, i) => i);
  if (categories.length === 0) return;
  const horizontal = chart.barDirection === "bar";
  // Word puts the first category next to the origin: leftmost for columns,
  // at the bottom for horizontal bars. Slots here run left→right / top→down.
  const fromFarEnd = horizontal ? !chart.categoriesReversed : chart.categoriesReversed;
  const order = fromFarEnd ? [...categories].reverse() : categories;
  const percent = chart.grouping === "percentStacked";
  const stacked = chart.grouping !== "clustered";

  // The value each bar spans: [from, to] per series per category.
  const spans = chart.series.map(() => categories.map((): [number, number] => [0, 0]));
  for (const c of categories) {
    let positive = 0;
    let negative = 0;
    const total = percent ? chart.series.reduce((sum, s) => sum + Math.abs(s.values[c] ?? 0), 0) || 1 : 1;
    chart.series.forEach((series, s) => {
      const value = (series.values[c] ?? 0) / total;
      if (!stacked) spans[s][c] = [0, value];
      else if (value >= 0) {
        spans[s][c] = [positive, positive + value];
        positive += value;
      } else {
        spans[s][c] = [negative, negative + value];
        negative += value;
      }
    });
  }
  const all = spans.flat().flat();
  const scale = niceScale(
    chart.valueAxis.min ?? Math.min(0, ...all),
    chart.valueAxis.max ?? (percent ? Math.max(1, ...all) : Math.max(0, ...all)),
    chart.valueAxis.majorUnit,
  );
  const valueFormat = chart.valueAxis.formatCode ?? (percent ? "0%" : chart.series[0]?.formatCode);

  // Room for the category labels and the value axis labels.
  const tickLabels = chart.valueAxis.visible ? scale.ticks.map((t) => formatChartNumber(t, valueFormat)) : [];
  const tickWidth = tickLabels.length > 0 ? Math.max(...tickLabels.map((t) => ctx.measure(t, size))) + 4 : 0;
  const categoryLabels = chart.categories.map((label) => label.trim());

  let plot: Box;
  let categoryLines: string[][];
  if (horizontal) {
    const labelWidth = chart.categoryAxisVisible
      ? Math.min(area.width * 0.35, Math.max(0, ...categoryLabels.map((l) => ctx.measure(l, size))) + 4)
      : 0;
    const bottom = tickLabels.length > 0 ? size * LINE_HEIGHT + 2 : 0;
    // The last tick label is centred on the plot's right edge: keep it inside the chart.
    const right = tickLabels.length > 0 ? ctx.measure(tickLabels[tickLabels.length - 1], size) / 2 : 0;
    plot = { x: area.x + labelWidth, y: area.y, width: area.width - labelWidth - right, height: area.height - bottom };
    const slot = plot.height / order.length;
    const maxLines = Math.max(1, Math.floor(slot / (size * LINE_HEIGHT)));
    categoryLines = categoryLabels.map((l) => wrap(ctx.textRenderer, l, size, labelWidth - 4, Math.min(2, maxLines)));
  } else {
    const slot = (area.width - tickWidth) / order.length;
    categoryLines = chart.categoryAxisVisible
      ? categoryLabels.map((l) => wrap(ctx.textRenderer, l, size, slot - 2, 3))
      : categoryLabels.map(() => []);
    const lines = Math.max(0, ...categoryLines.map((l) => l.length));
    const bottom = lines * size * LINE_HEIGHT + (lines > 0 ? 3 : 0);
    plot = { x: area.x + tickWidth, y: area.y, width: area.width - tickWidth, height: area.height - bottom };
  }
  if (plot.width <= 4 || plot.height <= 4) return;

  // Value → position along the value axis.
  const valueAt = (value: number) => {
    const t = (value - scale.min) / (scale.max - scale.min || 1);
    return horizontal ? plot.x + t * plot.width : plot.y + plot.height - t * plot.height;
  };

  if (chart.valueAxis.gridlines) {
    for (const tick of scale.ticks) {
      const p = valueAt(tick);
      if (horizontal) ctx.line(p, plot.y, p, plot.y + plot.height, GRID_COLOR);
      else ctx.line(plot.x, p, plot.x + plot.width, p, GRID_COLOR);
    }
  }
  scale.ticks.forEach((tick, i) => {
    if (tickLabels.length === 0) return;
    const p = valueAt(tick);
    if (horizontal) ctx.text(tickLabels[i], p, plot.y + plot.height + size * 1.05, size, "middle");
    else ctx.text(tickLabels[i], plot.x - 4, p + size * 0.35, size, "end");
  });

  const slot = (horizontal ? plot.height : plot.width) / order.length;
  // Like Word, label every k-th category when the labels would collide.
  const labelExtent = horizontal
    ? size * LINE_HEIGHT * Math.max(1, ...categoryLines.map((l) => l.length))
    : Math.max(1, ...categoryLines.flat().map((line) => ctx.measure(line, size) + 2));
  const labelStride = Math.max(1, Math.ceil(labelExtent / slot));
  const n = stacked ? 1 : chart.series.length;
  const overlap = stacked ? 1 : Math.max(-1, Math.min(1, chart.overlap / 100));
  const barWidth = slot / (n - (n - 1) * overlap + chart.gapWidth / 100);
  const groupWidth = barWidth * (n - (n - 1) * overlap);
  const zero = valueAt(Math.max(scale.min, Math.min(scale.max, 0)));

  order.forEach((c, position) => {
    const slotStart = (horizontal ? plot.y : plot.x) + position * slot;
    const groupStart = slotStart + (slot - groupWidth) / 2;
    chart.series.forEach((series, s) => {
      const raw = series.values[c];
      if (raw === null || raw === undefined) return;
      const offset = stacked ? 0 : s * barWidth * (1 - overlap);
      const [from, to] = spans[s][c];
      const a = valueAt(Math.max(scale.min, Math.min(scale.max, from)));
      const b = valueAt(Math.max(scale.min, Math.min(scale.max, to)));
      const color = chart.varyColors && chart.series.length === 1 ? pointColor(chart, series, s, c, theme) : seriesPointColor(series, s, c, theme);
      // Horizontal bars run top-down within a group in Word's order.
      const along = horizontal ? groupStart + (stacked ? 0 : (n - 1 - s) * barWidth * (1 - overlap)) : groupStart + offset;
      if (horizontal) ctx.rect(Math.min(a, b), along, Math.abs(b - a), barWidth, color);
      else ctx.rect(along, Math.min(a, b), barWidth, Math.abs(b - a), color);

      const label = dataLabel(series, raw, chart.categories[c], percent ? to - from : undefined);
      if (label) {
        const labelSize = sizes.label;
        const labelWidth = ctx.measure(label, labelSize);
        const fits = Math.abs(b - a) > (horizontal ? labelWidth + 4 : labelSize * 1.4);
        const end = b;
        const sign = to >= from ? 1 : -1;
        // Outside the bar's end, unless that runs off the plot (then just inside it).
        const outsideRoom = horizontal
          ? sign > 0
            ? plot.x + plot.width - end
            : end - plot.x
          : sign > 0
            ? end - plot.y
            : plot.y + plot.height - end;
        const needed = horizontal ? labelWidth + 3 : labelSize + 3;
        const inside = fits && (stacked || outsideRoom < needed);
        const fill = inside ? contrastText(color) : TEXT_COLOR;
        if (horizontal) {
          const y = along + barWidth / 2 + labelSize * 0.35;
          if (inside && stacked) ctx.text(label, (a + b) / 2, y, labelSize, "middle", fill);
          else if (inside) ctx.text(label, end - sign * 3, y, labelSize, sign > 0 ? "end" : "start", fill);
          else ctx.text(label, end + sign * 3, y, labelSize, sign > 0 ? "start" : "end", fill);
        } else {
          const x = along + barWidth / 2;
          if (inside && stacked) ctx.text(label, x, (a + b) / 2 + labelSize * 0.35, labelSize, "middle", fill);
          else if (inside) ctx.text(label, x, sign > 0 ? end + labelSize + 1 : end - 3, labelSize, "middle", fill);
          else ctx.text(label, x, sign > 0 ? end - 3 : end + labelSize + 1, labelSize, "middle", fill);
        }
      }
    });

    const lines = position % labelStride === 0 ? (categoryLines[c] ?? []) : [];
    if (horizontal) {
      const middle = slotStart + slot / 2 - ((lines.length - 1) * size * LINE_HEIGHT) / 2 + size * 0.35;
      lines.forEach((line, i) => ctx.text(line, plot.x - 4, middle + i * size * LINE_HEIGHT, size, "end"));
    } else {
      lines.forEach((line, i) =>
        ctx.text(line, slotStart + slot / 2, plot.y + plot.height + size * (1.05 + i * LINE_HEIGHT), size, "middle"),
      );
    }
  });

  // The category axis line, at zero.
  if (horizontal) ctx.line(zero, plot.y, zero, plot.y + plot.height, AXIS_COLOR);
  else ctx.line(plot.x, zero, plot.x + plot.width, zero, AXIS_COLOR);
}

/** Tick positions with a step of 1, 2, 2.5 or 5 × 10ⁿ, about five intervals. */
export function niceScale(min: number, max: number, majorUnit?: number): { min: number; max: number; ticks: number[] } {
  let lo = min;
  let hi = max;
  if (hi === lo) hi = lo + 1;
  const rough = (hi - lo) / 5;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = majorUnit && majorUnit > 0 ? majorUnit : ([1, 2, 2.5, 5, 10].find((m) => m * power >= rough) ?? 10) * power;
  lo = Math.floor(lo / step + 1e-9) * step;
  hi = Math.ceil(hi / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let t = lo; t <= hi + step / 1000 && ticks.length < 50; t += step) ticks.push(Number(t.toPrecision(12)));
  return { min: lo, max: hi, ticks };
}

/* ----------------------------------- pie ----------------------------------- */

function drawPie(ctx: Canvas, chart: ChartModel, area: Box, size: number, theme: ThemeColors): void {
  // Word draws only the first series of a pie.
  const series = chart.series[0];
  if (!series) return;
  const values = series.values.map((v) => (v !== null && v > 0 ? v : 0));
  const total = values.reduce((sum, v) => sum + v, 0);
  if (total <= 0) return;
  const hole = chart.kind === "doughnut" ? Math.max(0.1, Math.min(0.9, chart.holeSize / 100)) : 0;

  // Slices and their labels first, so the radius can make room for labels outside.
  const slices: { start: number; sweep: number; color: string; label: string; width: number }[] = [];
  let angle = (chart.firstSliceAngle * Math.PI) / 180;
  values.forEach((value, i) => {
    if (value <= 0) return;
    const sweep = (value / total) * Math.PI * 2;
    const label = dataLabel(series, series.values[i] ?? 0, chart.categories[i], value / total);
    slices.push({ start: angle, sweep, color: pointColor(chart, series, 0, i, theme), label, width: ctx.measure(label, size) });
    angle += sweep;
  });

  const fullRadius = Math.max(4, Math.min(area.width, area.height) / 2 - 2);
  // A label fits inside its slice when the arc at the label's radius is wider than the label.
  const fitsInside = (slice: (typeof slices)[number], radius: number) => {
    const at = radius * (hole > 0 ? (1 + hole) / 2 : 0.62);
    return slice.sweep * at > slice.width + 2 && slice.sweep > 0.25 && radius * (1 - hole) > size * 1.4;
  };
  const outside = slices.filter((slice) => slice.label && !fitsInside(slice, fullRadius));
  const outsideWidth = Math.max(0, ...outside.map((slice) => slice.width));
  const radius =
    outside.length > 0
      ? Math.max(4, Math.min(area.height / 2 - size * 1.2, area.width / 2 - outsideWidth - size * 1.2, fullRadius))
      : fullRadius;
  const cx = area.x + area.width / 2;
  const cy = area.y + area.height / 2;

  for (const slice of slices) ctx.slice(cx, cy, radius, radius * hole, slice.start, slice.start + slice.sweep, slice.color);

  const placedOutside: { x: number; y: number; anchorX: number; anchorY: number; text: string; right: boolean }[] = [];
  for (const slice of slices) {
    if (!slice.label) continue;
    const mid = slice.start + slice.sweep / 2;
    if (fitsInside(slice, radius)) {
      const at = radius * (hole > 0 ? (1 + hole) / 2 : 0.62);
      ctx.text(slice.label, cx + Math.sin(mid) * at, cy - Math.cos(mid) * at + size * 0.35, size, "middle", contrastText(slice.color));
      continue;
    }
    const right = Math.sin(mid) >= 0;
    placedOutside.push({
      text: slice.label,
      right,
      anchorX: cx + Math.sin(mid) * radius,
      anchorY: cy - Math.cos(mid) * radius,
      x: cx + Math.sin(mid) * (radius + size * 0.8),
      y: cy - Math.cos(mid) * (radius + size * 0.8),
    });
  }
  // Outside labels on each side are pushed apart so none overlap; a leader line joins each to its slice.
  for (const right of [true, false]) {
    const side = placedOutside.filter((label) => label.right === right).sort((p, q) => p.y - q.y);
    const gap = size * 1.15;
    for (let i = 1; i < side.length; i += 1) side[i].y = Math.max(side[i].y, side[i - 1].y + gap);
    const overflow = side.length > 0 ? side[side.length - 1].y - (area.y + area.height - size * 0.3) : 0;
    if (overflow > 0) {
      for (const label of side) label.y -= overflow;
      for (let i = side.length - 2; i >= 0; i -= 1) side[i].y = Math.min(side[i].y, side[i + 1].y - gap);
    }
    for (const label of side) {
      const x = label.x + (right ? 2 : -2);
      ctx.line(label.anchorX, label.anchorY, label.x, label.y, LEADER_COLOR);
      ctx.text(label.text, x, label.y + size * 0.35, size, right ? "start" : "end");
    }
  }
}

/* --------------------------------- shared --------------------------------- */

function dataLabel(series: ChartSeries, value: number, category: string | undefined, share: number | undefined): string {
  const parts: string[] = [];
  const { labels } = series;
  if (labels.showCategory && category) parts.push(category);
  if (labels.showValue) parts.push(formatChartNumber(value, labels.formatCode ?? series.formatCode));
  if (labels.showPercent && share !== undefined) parts.push(formatChartNumber(share, "0%"));
  return parts.join("; ");
}

function seriesColor(series: ChartSeries, index: number, theme: ThemeColors): string {
  return series.color ?? paletteColor(index, theme);
}

function seriesPointColor(series: ChartSeries, s: number, c: number, theme: ThemeColors): string {
  return series.pointColors[c] ?? seriesColor(series, s, theme);
}

function pointColor(chart: ChartModel, series: ChartSeries, _s: number, c: number, theme: ThemeColors): string {
  return series.pointColors[c] ?? (chart.kind === "bar" && series.color ? series.color : paletteColor(c, theme));
}

function contrastText(fill: string): string {
  if (!/^#[0-9A-F]{6}$/i.test(fill)) return TEXT_COLOR;
  const [red, green, blue] = hexToRgb(fill);
  const luminance = (0.299 * red + 0.587 * green + 0.114 * blue) / 255;
  return luminance < 0.55 ? "#FFFFFF" : "#262626";
}

/** Splits `text` into at most `maxLines` lines no wider than `width`; the last is shortened with "…". */
export function wrap(text: ChartTextRenderer, value: string, size: number, width: number, maxLines: number): string[] {
  const words = value.split(/\s+/).filter(Boolean);
  if (words.length === 0 || width <= 0) return [];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (text.width(candidate, size) <= width || !current) current = candidate;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = truncate(text, `${kept[maxLines - 1]} ${lines.slice(maxLines).join(" ")}`, size, width);
    return kept;
  }
  return lines.map((line) => truncate(text, line, size, width));
}

function truncate(text: ChartTextRenderer, value: string, size: number, width: number): string {
  if (text.width(value, size) <= width) return value;
  let cut = value;
  while (cut.length > 1 && text.width(`${cut}…`, size) > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

class Canvas {
  readonly parts: string[] = [];
  readonly textRenderer: ChartTextRenderer;

  constructor(textRenderer: ChartTextRenderer) {
    this.textRenderer = textRenderer;
  }

  measure(value: string, size: number): number {
    return this.textRenderer.width(value, size);
  }

  rect(x: number, y: number, width: number, height: number, fill: string): void {
    if (fill === "none" || width <= 0 || height <= 0) return;
    this.parts.push(`<rect x="${r(x)}" y="${r(y)}" width="${r(width)}" height="${r(height)}" fill="${fill}"/>`);
  }

  line(x1: number, y1: number, x2: number, y2: number, stroke: string): void {
    this.parts.push(`<line x1="${r(x1)}" y1="${r(y1)}" x2="${r(x2)}" y2="${r(y2)}" stroke="${stroke}" stroke-width="0.75"/>`);
  }

  text(value: string, x: number, y: number, size: number, anchor: TextAnchor, color: string = TEXT_COLOR): void {
    this.parts.push(this.textRenderer.draw(value, x, y, size, anchor, color));
  }

  slice(cx: number, cy: number, outer: number, inner: number, start: number, end: number, fill: string): void {
    if (fill === "none") return;
    const point = (radius: number, angle: number) => `${r(cx + Math.sin(angle) * radius)} ${r(cy - Math.cos(angle) * radius)}`;
    if (end - start >= Math.PI * 2 - 1e-6) {
      // A full circle: two arcs, since one arc can't start and end on the same point.
      const ring =
        inner > 0
          ? `<path fill-rule="evenodd" d="M ${point(outer, 0)} A ${r(outer)} ${r(outer)} 0 1 1 ${point(outer, Math.PI)} A ${r(outer)} ${r(outer)} 0 1 1 ${point(outer, 0)} Z M ${point(inner, 0)} A ${r(inner)} ${r(inner)} 0 1 1 ${point(inner, Math.PI)} A ${r(inner)} ${r(inner)} 0 1 1 ${point(inner, 0)} Z" fill="${fill}"/>`
          : `<circle cx="${r(cx)}" cy="${r(cy)}" r="${r(outer)}" fill="${fill}"/>`;
      this.parts.push(ring);
      return;
    }
    const large = end - start > Math.PI ? 1 : 0;
    const outerArc = `M ${point(outer, start)} A ${r(outer)} ${r(outer)} 0 ${large} 1 ${point(outer, end)}`;
    const back =
      inner > 0
        ? ` L ${point(inner, end)} A ${r(inner)} ${r(inner)} 0 ${large} 0 ${point(inner, start)} Z`
        : ` L ${r(cx)} ${r(cy)} Z`;
    this.parts.push(`<path d="${outerArc}${back}" fill="${fill}" stroke="#FFFFFF" stroke-width="0.75"/>`);
  }
}

function r(value: number): number {
  return Math.round(value * 100) / 100;
}
