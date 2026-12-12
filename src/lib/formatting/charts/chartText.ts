/**
 * Chart text, drawn as outlines (DIO-102).
 *
 * A chart reaches the page as an SVG `<img>`. An image can't use the page's
 * web fonts, and serverless Chromium has no system fonts but Open Sans, so
 * SVG `<text>` would print in whatever face the machine happens to have.
 * Instead every label is converted to glyph outlines from the embedded
 * Arimo (metric-compatible with Arial) with fontkit: the chart looks the
 * same everywhere and the PDF gains no font.
 *
 * If the font file can't be read, labels fall back to SVG `<text>` in a
 * generic sans-serif, so a chart is never lost over its labels.
 */

import fontkit from "@pdf-lib/fontkit";
import { escapeHtml } from "../../html.ts";
import { readFontFile } from "../../pdf/fonts.ts";

export type TextAnchor = "start" | "middle" | "end";

export interface ChartTextRenderer {
  /** Advance width in points of `text` set at `sizePt`. */
  width(text: string, sizePt: number): number;
  /** SVG for `text` with its baseline at `y`, anchored at `x`. */
  draw(text: string, x: number, y: number, sizePt: number, anchor: TextAnchor, color: string): string;
}

const CHART_FONT_FILE = "Arimo-VariableWght.ttf";

interface FontLike {
  unitsPerEm: number;
  layout(text: string): {
    advanceWidth: number;
    glyphs: { path: { toSVG(): string } }[];
    positions: { xAdvance: number; xOffset: number; yOffset: number }[];
  };
}

let cachedFont: FontLike | null | undefined;

function loadFont(): FontLike | null {
  if (cachedFont !== undefined) return cachedFont;
  try {
    cachedFont = (fontkit as unknown as { create(bytes: Uint8Array): FontLike }).create(readFontFile(CHART_FONT_FILE));
  } catch {
    cachedFont = null;
  }
  return cachedFont;
}

export function chartTextRenderer(): ChartTextRenderer {
  const font = loadFont();
  return font ? outlineRenderer(font) : fallbackRenderer();
}

function outlineRenderer(font: FontLike): ChartTextRenderer {
  const widthCache = new Map<string, number>();
  const unitsWidth = (text: string) => {
    let width = widthCache.get(text);
    if (width === undefined) {
      width = font.layout(text).advanceWidth;
      widthCache.set(text, width);
    }
    return width;
  };
  return {
    width: (text, sizePt) => (unitsWidth(text) * sizePt) / font.unitsPerEm,
    draw(text, x, y, sizePt, anchor, color) {
      if (text.length === 0) return "";
      const run = font.layout(text);
      const scale = sizePt / font.unitsPerEm;
      const total = run.advanceWidth * scale;
      const startX = anchor === "start" ? x : anchor === "middle" ? x - total / 2 : x - total;
      let pen = 0;
      const parts: string[] = [];
      run.glyphs.forEach((glyph, i) => {
        const position = run.positions[i];
        const d = glyph.path.toSVG();
        if (d) parts.push(`<path transform="translate(${r(pen + position.xOffset)} ${r(position.yOffset)})" d="${d}"/>`);
        pen += position.xAdvance;
      });
      // Font units are y-up; flip them onto the SVG's y-down baseline.
      return `<g fill="${color}" transform="translate(${r(startX)} ${r(y)}) scale(${scale} ${-scale})">${parts.join("")}</g>`;
    },
  };
}

/** About Arial's average advance; only used without the font file. */
const FALLBACK_EM_RATIO = 0.52;

function fallbackRenderer(): ChartTextRenderer {
  return {
    width: (text, sizePt) => text.length * sizePt * FALLBACK_EM_RATIO,
    draw: (text, x, y, sizePt, anchor, color) =>
      text.length === 0
        ? ""
        : `<text x="${r(x)}" y="${r(y)}" font-family="Arial, Helvetica, sans-serif" font-size="${r(sizePt)}" text-anchor="${anchor}" fill="${color}">${escapeHtml(text)}</text>`,
  };
}

function r(value: number): number {
  return Math.round(value * 100) / 100;
}
