/**
 * A CV uploaded as one .docx with headings and no Índice (DIO-86), or with
 * one made by Word (DIO-91).
 *
 * It needs the same generated Índice and section numbering as a multi-file
 * CV, but there are no chapter files to say where the body starts, so that is
 * read off the headings here.
 *
 * A Word table of contents is replaced (`wordToc.ts`). A file with an Índice
 * typed by hand is left alone: generating one next to it would give the
 * student two.
 */

import { blockText, headingLevelOf, splitTopLevelBlocks } from "./blocks.ts";
import type { HtmlBlock } from "./blocks.ts";
import { detectSourceCover, isFrontMatterTitle, normalizeForMatch, splitMasterAfterToc } from "./frontMatter.ts";
import type { MasterAfterTocSplit } from "./frontMatter.ts";
import { detectStaleToc } from "./toc.ts";
import { applyTocOutline, detectWordToc } from "./wordToc.ts";
import { dropLeadingDocumentTitle } from "../formatting/extractName.ts";

const TOC_TITLE_PATTERN = /^(indice|sumario|tabela de conteudos)$/;
/** Word's TOC field links each of its lines to a `_Toc…` bookmark. */
const WORD_TOC_LINK_PATTERN = /href="#_Toc/;

function hasOwnToc(blocks: HtmlBlock[]): boolean {
  return (
    detectStaleToc(blocks) !== undefined ||
    blocks.some((block) => TOC_TITLE_PATTERN.test(normalizeForMatch(blockText(block.html)))) ||
    // Two or more: a lone link is a cross-reference, not a table of contents.
    blocks.filter((block) => WORD_TOC_LINK_PATTERN.test(block.html)).length >= 2
  );
}

/** A block that a reader would see (Word leaves empty bookmark anchors around). */
function isVisible(block: HtmlBlock): boolean {
  return blockText(block.html).length > 0 || /<(img|table)\b/i.test(block.html);
}

/**
 * The document's title typed as a heading: the first heading, with nothing
 * under it before the next one, which is either its sibling or the first of
 * the sections below a title that has no sibling.
 */
function titleHeadingIndex(blocks: HtmlBlock[]): number {
  const first = blocks.findIndex((block) => headingLevelOf(block.tag) !== undefined);
  if (first === -1) return -1;
  const next = blocks.slice(first + 1).find(isVisible);
  const nextLevel = next ? headingLevelOf(next.tag) : undefined;
  if (nextLevel === undefined) return -1;
  const level = headingLevelOf(blocks[first].tag) as number;
  const hasSibling = blocks.slice(first + 1).some((block) => headingLevelOf(block.tag) === level);
  return nextLevel <= level || !hasSibling ? first : -1;
}

/**
 * Front matter is everything before the first section that is neither the
 * title nor a recognised front-matter section (or inside one). The rest is
 * body.
 */
export function splitSingleDocument(blocks: HtmlBlock[]): MasterAfterTocSplit {
  const title = titleHeadingIndex(blocks);
  let frontMatterLevel: number | undefined;
  for (let i = 0; i < blocks.length; i += 1) {
    const level = headingLevelOf(blocks[i].tag);
    if (level === undefined || i === title) continue;
    if (frontMatterLevel !== undefined && level > frontMatterLevel) continue;
    if (!isFrontMatterTitle(blockText(blocks[i].html))) {
      return { frontMatter: blocks.slice(0, i), body: blocks.slice(i) };
    }
    frontMatterLevel = level;
  }
  return { frontMatter: blocks, body: [] };
}

/** Whether a lone .docx gets a generated Índice. */
export function outlinesSingleDocument(html: string): boolean {
  let blocks = splitTopLevelBlocks(html);
  // A cover ends before the table of contents, however short both are.
  const cover = detectSourceCover(blocks.slice(0, detectWordToc(blocks)?.startIndex));
  if (cover) blocks = blocks.slice(cover.blockCount);
  blocks = dropLeadingDocumentTitle(blocks);
  const wordToc = detectWordToc(blocks);
  if (wordToc) {
    const after = applyTocOutline(blocks.slice(wordToc.endIndex + 1), wordToc.entries);
    return splitMasterAfterToc(after).body.length > 0;
  }
  return !hasOwnToc(blocks) && splitSingleDocument(blocks).body.length > 0;
}
