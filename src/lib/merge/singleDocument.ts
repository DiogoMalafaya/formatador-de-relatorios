/**
 * A CV uploaded as one .docx with headings but no Índice (DIO-86).
 *
 * It needs the same generated Índice and section numbering as a multi-file
 * CV, but there are no chapter files to say where the body starts, so that is
 * read off the headings here.
 *
 * A file that brings its own table of contents is left alone: generating one
 * next to it would give the student two (rebuilding theirs is DIO-91).
 */

import { blockText, headingLevelOf, splitTopLevelBlocks } from "./blocks.ts";
import type { HtmlBlock } from "./blocks.ts";
import { detectSourceCover, isFrontMatterTitle, normalizeForMatch } from "./frontMatter.ts";
import type { MasterAfterTocSplit } from "./frontMatter.ts";
import { detectStaleToc } from "./toc.ts";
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

/** Whether a lone .docx gets the generated Índice and section numbering. */
export function outlinesSingleDocument(html: string): boolean {
  let blocks = splitTopLevelBlocks(html);
  const cover = detectSourceCover(blocks);
  if (cover) blocks = blocks.slice(cover.blockCount);
  blocks = dropLeadingDocumentTitle(blocks);
  return !hasOwnToc(blocks) && splitSingleDocument(blocks).body.length > 0;
}
