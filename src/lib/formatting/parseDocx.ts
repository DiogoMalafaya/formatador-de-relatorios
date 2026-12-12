/**
 * .docx → semantic HTML (DIO-10).
 *
 * mammoth does the structural conversion (headings, lists, tables survive as
 * their HTML equivalents by default). This module adds what mammoth doesn't:
 * counting images and tables for the warnings in `warnings.ts`, and detecting
 * the structures the engine cannot safely reformat (nested tables, and
 * anything mammoth itself couldn't map — mammoth reports those as
 * `messages` rather than throwing).
 *
 * Word charts, which mammoth skips, are drawn from their cached data and
 * swapped for pictures first (`charts/docxCharts.ts`, DIO-102), so from here
 * on a chart is an image like any other.
 */

import mammoth from "mammoth";
import { hashImage, imageAttributes, imagePixelSize, readImageExtents } from "./images.ts";
import type { ParsedImage } from "./images.ts";
import { summariseMammothWarnings } from "./mammothMessages.ts";
import { convertDocxCharts, figureFromAltText } from "./charts/docxCharts.ts";
import { placeFloatingFigures } from "./charts/placeCharts.ts";

const STYLE_MAP = [
  "p[style-name='Heading 1'] => h1:fresh",
  "p[style-name='Heading 2'] => h2:fresh",
  "p[style-name='Heading 3'] => h3:fresh",
  "p[style-name='Title'] => h1:fresh",
  // Word's built-in caption style: stored as "caption", shown as "Legenda"
  // in a pt-PT Word. Table captions are recognised by text too (tables.ts).
  "p[style-name='caption'] => p.caption:fresh",
  "p[style-name='Caption'] => p.caption:fresh",
  "p[style-name='Legenda'] => p.caption:fresh",
  // Word's table of contents: the class keeps each line's level (DIO-91).
  "p[style-name='TOC Heading'] => p:fresh",
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((level) => `p[style-name='toc ${level}'] => p.toc-level-${level}:fresh`),
];

export interface ParsedDocument {
  /** Semantic HTML — body content only, no <html>/<head>. */
  html: string;
  imageCount: number;
  /**
   * Facts about each image (pixel size, Word placement size), for the
   * profile's keep/omit decision and the low-resolution check (DIO-49).
   * Index i matches `data-lauda-img="i"` in `html`. Empty for a merged
   * document: the policy runs per source, before the merge.
   */
  images: ParsedImage[];
  /** Top-level tables only; nested ones are counted separately and flagged. */
  tableCount: number;
  headingCounts: { h1: number; h2: number; h3: number };
  /** Word count of the visible text, used for the page-limit estimate. */
  wordCount: number;
  /** Free-text descriptions of structures mammoth could not map cleanly. */
  unsupportedStructures: string[];
}

export async function parseDocxDocument(source: Buffer): Promise<ParsedDocument> {
  let imageCount = 0;
  const images: ParsedImage[] = [];
  const charts = await convertDocxCharts(source);
  const buffer = charts.buffer;
  const extents = await readImageExtents(buffer);

  const result = await mammoth.convertToHtml(
    { buffer },
    {
      styleMap: STYLE_MAP,
      convertImage: mammoth.images.imgElement(async (image) => {
        // Claimed before the first await, so indexes follow document order.
        const index = imageCount;
        imageCount += 1;
        const bytes = await image.read();
        const pixels = imagePixelSize(bytes);
        const placed = extents.get(hashImage(bytes));
        const parsedImage: ParsedImage = {
          index,
          ...(pixels ? { widthPx: pixels.width, heightPx: pixels.height } : {}),
          ...(placed ? { placedWidthPt: placed.widthPt, placedHeightPt: placed.heightPt } : {}),
        };
        images[index] = parsedImage;
        // Charts and floating pictures, marked by docxCharts.ts, are placed after conversion.
        // mammoth sets `altText` on the image, but its type definitions omit it.
        const figure = figureFromAltText((image as { altText?: string }).altText);
        return {
          src: `data:${image.contentType};base64,${bytes.toString("base64")}`,
          ...imageAttributes(parsedImage),
          ...(figure ? { alt: figure.alt, "data-lauda-figure": figure.figure } : {}),
        };
      }),
    },
  );

  // The figure marks have done their job once the figures are placed.
  const html = placeFloatingFigures(result.value).replace(/\sdata-lauda-figure="[^"]*"/g, "");
  // Raw mammoth messages are English and mostly about Word styles the student
  // can't act on; only the ones that can change the output survive (DIO-97).
  const unsupportedStructures = summariseMammothWarnings(
    result.messages.filter((message) => message.type === "warning").map((message) => message.message),
  );
  unsupportedStructures.push(...charts.unsupported);

  const { tableCount, nestedTableCount } = countTables(html);
  if (nestedTableCount > 0) {
    unsupportedStructures.push(
      nestedTableCount === 1
        ? "1 tabela aninhada dentro de outra tabela"
        : `${nestedTableCount} tabelas aninhadas dentro de outras tabelas`,
    );
  }

  return {
    html,
    imageCount,
    images,
    tableCount,
    headingCounts: countHeadings(html),
    wordCount: countWords(html),
    unsupportedStructures,
  };
}

/**
 * Counts `<table>` elements, tracking nesting depth via a simple tag scan —
 * mammoth's own HTML is well-formed, so this doesn't need a full DOM parser.
 * Only depth-1 tables count toward `tableCount`; anything deeper is a nested
 * table, which the norms don't contemplate and the engine can't safely
 * reformat.
 */
function countTables(html: string): { tableCount: number; nestedTableCount: number } {
  let depth = 0;
  let tableCount = 0;
  let nestedTableCount = 0;
  const tagPattern = /<(\/?)table[\s>]/gi;
  let match: RegExpExecArray | null;
  while ((match = tagPattern.exec(html)) !== null) {
    const isClosing = match[1] === "/";
    if (!isClosing) {
      depth += 1;
      if (depth === 1) {
        tableCount += 1;
      } else {
        nestedTableCount += 1;
      }
    } else if (depth > 0) {
      depth -= 1;
    }
  }
  return { tableCount, nestedTableCount };
}

function countHeadings(html: string): { h1: number; h2: number; h3: number } {
  const count = (tag: string) => (html.match(new RegExp(`<${tag}[\\s>]`, "gi")) ?? []).length;
  return { h1: count("h1"), h2: count("h2"), h3: count("h3") };
}

function countWords(html: string): number {
  const text = html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .trim();
  if (text.length === 0) return 0;
  return text.split(/\s+/).length;
}
