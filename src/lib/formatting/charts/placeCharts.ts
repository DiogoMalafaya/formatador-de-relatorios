/**
 * Puts each floating figure (a chart, or a floating picture) in a paragraph
 * of its own, next to its caption (DIO-102).
 *
 * Word anchors a floating chart or picture to a paragraph, so mammoth emits
 * the picture *inside* that paragraph, usually at its start, mixed with its
 * text. `docxCharts.ts` marks these pictures with `data-lauda-figure`;
 * inline pictures are never marked and stay exactly where they are. And the "Figura N" captions of floating charts are mostly floating
 * text boxes, which mammoth emits as paragraphs right after the anchoring
 * one. `figures.ts` only recognises a figure as a paragraph holding nothing
 * but images, with its caption next to it, so here:
 *
 * - every figure (one Word drawing; a group of charts stays together) leaves
 *   the paragraph it was anchored to and becomes its own paragraph;
 * - the figures go right after the anchoring paragraph, each followed by
 *   one of the figure captions that come next (in order), so two charts
 *   anchored to one paragraph with two captions after it become
 *   chart, caption, chart, caption. Empty paragraphs and "Fonte:" /
 *   "Legenda:" lines between those captions stay with the caption before
 *   them;
 * - with no caption right after the anchoring paragraph, a caption after
 *   the *next* paragraph is taken (text flows beside a floating figure, so
 *   its caption is often a paragraph further down), unless a picture
 *   follows that caption, which makes it the caption above that picture;
 * - an anchoring paragraph that is itself a figure caption gets the figure
 *   right before it; one that is a table caption keeps its table, and the
 *   figures go before it.
 *
 * Figures inside tables and lists are left where they are.
 */

import { blockText, splitTopLevelBlocks } from "../../merge/blocks.ts";
import type { HtmlBlock } from "../../merge/blocks.ts";
import { isCaptionBlock, isCaptionNoteBlock } from "../captions.ts";

const FIGURE_IMG_PATTERN = /<img\b[^>]*\sdata-lauda-figure="([\w-]+)"[^>]*>/gi;

export function placeFloatingFigures(html: string): string {
  if (!/\sdata-lauda-figure="/.test(html)) return html;
  const blocks = splitTopLevelBlocks(html);
  const out: HtmlBlock[] = [];

  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    const anchorable = block.tag === "p" || /^h[1-6]$/.test(block.tag);
    if (!anchorable || !new RegExp(FIGURE_IMG_PATTERN.source, "i").test(block.html)) {
      out.push(block);
      continue;
    }

    const { remaining, figures } = extractFigures(block.html);
    const anchor: HtmlBlock | undefined =
      blockText(remaining).length > 0 || /<img\b/i.test(remaining) ? { tag: block.tag, html: remaining } : undefined;
    const figureBlocks = figures.map((images): HtmlBlock => ({ tag: "p", html: `<p>${groupedImages(images)}</p>` }));

    if (!anchor && figureBlocks.length === 1) {
      out.push(figureBlocks[0]);
      continue;
    }

    const anchorIsFigureCaption = anchor !== undefined && isCaptionBlock(anchor, "figure");
    // Each caption with the notes that follow it.
    const captions: HtmlBlock[][] = anchorIsFigureCaption && anchor ? [[anchor]] : [];
    const leading: HtmlBlock[] = [];
    let next = i + 1;
    let pending: HtmlBlock[] = [];
    while (next < blocks.length) {
      const candidate = blocks[next];
      if (isCaptionNoteBlock(candidate)) {
        pending.push(candidate);
        next += 1;
        continue;
      }
      if (captions.length >= figureBlocks.length || !isCaptionBlock(candidate, "figure")) break;
      if (captions.length === 0) leading.push(...pending);
      else captions[captions.length - 1].push(...pending);
      pending = [];
      captions.push([candidate]);
      next += 1;
    }
    // Notes after the last caption are left where they were.
    next -= pending.length;

    // No caption next to it: one a paragraph further down.
    let between: HtmlBlock | undefined;
    if (captions.length === 0 && anchor && !isCaptionBlock(anchor, "table")) {
      const [paragraph, caption, after] = [blocks[next], blocks[next + 1], blocks[next + 2]];
      const plain = paragraph?.tag === "p" && !/<img\b/i.test(paragraph.html) && !isCaptionBlock(paragraph, "table");
      if (plain && isCaptionBlock(caption, "figure") && !/<img\b/i.test(caption?.html ?? "") && !/<img\b/i.test(after?.html ?? "")) {
        between = paragraph;
        captions.push([caption]);
        next += 2;
      }
    }
    const paired = interleave(figureBlocks, captions);

    if (anchorIsFigureCaption) out.push(...paired);
    else if (anchor && isCaptionBlock(anchor, "table")) out.push(...paired, anchor);
    else out.push(...(anchor ? [anchor] : []), ...(between ? [between] : []), ...paired);
    out.push(...leading.filter((block) => !paired.includes(block)));
    i = next - 1;
  }

  return out.map((block) => block.html).join("");
}

/** The figure pictures of a block grouped by figure, in order, and the block without them. */
function extractFigures(html: string): { remaining: string; figures: string[][] } {
  const byFigure = new Map<string, string[]>();
  const remaining = html.replace(new RegExp(FIGURE_IMG_PATTERN.source, "gi"), (tag, figure: string) => {
    const images = byFigure.get(figure) ?? [];
    images.push(tag);
    byFigure.set(figure, images);
    return "";
  });
  return { remaining, figures: [...byFigure.values()] };
}

/**
 * Charts of one group share the text width by their Word widths, so a pair
 * that was side by side in Word stays side by side even when the group is
 * wider than our text column.
 */
function groupedImages(images: readonly string[]): string {
  if (images.length < 2) return images.join("");
  const widths = images.map((tag) => Number(/width:\s*([\d.]+)pt/.exec(tag)?.[1] ?? "0"));
  const total = widths.reduce((sum, width) => sum + width, 0);
  if (total <= 0) return images.join("");
  return images
    .map((tag, i) => {
      const share = Math.floor((widths[i] / total) * 1000) / 10;
      return tag.replace(/\sstyle="([^"]*)"/, (_, style: string) => ` style="${style}; max-width: ${share}%"`);
    })
    .join("");
}

function interleave(figures: readonly HtmlBlock[], captions: readonly HtmlBlock[][]): HtmlBlock[] {
  const out: HtmlBlock[] = [];
  figures.forEach((figure, i) => {
    out.push(figure);
    if (captions[i]) out.push(...captions[i]);
  });
  // Can't happen (captions are collected up to the figure count), but never drop text.
  for (const extra of captions.slice(figures.length)) out.push(...extra);
  return out;
}
