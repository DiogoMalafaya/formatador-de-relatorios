/**
 * A table of contents made by Word itself (DIO-91).
 *
 * Its page numbers are those of the student's own file, so it is always
 * replaced by the generated Índice. It also records the outline the student
 * meant, which the heading styles often don't: an entry can point at a plain
 * paragraph, or at a heading styled one level off. That outline is applied
 * to the blocks before the new Índice is built from their headings.
 */

import { blockText, headingLevelOf } from "./blocks.ts";
import type { HtmlBlock } from "./blocks.ts";
import { normalizeForMatch } from "./frontMatter.ts";

export interface WordTocEntry {
  /** The `_Toc…` bookmark the line links to. */
  anchor: string;
  /** From the line's "toc N" style, when it has one. */
  level?: number;
  /** The line without its number and page. */
  title: string;
}

export interface WordToc {
  /** First block of the TOC, its title included. */
  startIndex: number;
  /** Last entry line (inclusive). */
  endIndex: number;
  entries: WordTocEntry[];
}

const TITLE_PATTERN = /^(indice( geral| de conteudos)?|sumario|tabela de conteudos|conteudos)$/;
/** Word builds lists of tables and figures from the same kind of links. */
const CAPTION_LIST_PATTERN = /^((lista|indice|index) (de|das|dos) (?!conteudos)|(tabela|quadro|figura|grafico|imagem) \d)/;
const LINK_PATTERN = /<a href="#(_Toc[^"]*)">([\s\S]*?)<\/a>/g;
const PAGE_PATTERN = /\s*(\d{1,3}|[ivxl]{1,7})$/i;

function isEntryLine(block: HtmlBlock): boolean {
  return (
    headingLevelOf(block.tag) === undefined &&
    block.html.includes('href="#_Toc') &&
    PAGE_PATTERN.test(blockText(block.html))
  );
}

const isBlank = (block: HtmlBlock) => blockText(block.html).length === 0 && !/<(img|table)\b/i.test(block.html);

function titleOf(line: string): string {
  return normalizeForMatch(line)
    .replace(PAGE_PATTERN, "")
    .replace(/^(\d+(\.\d+)*\.?|[ivxl]+ ?[.)–-])\s*/, "")
    .trim();
}

/** The first run of two or more linked entry lines that isn't a caption list. */
export function detectWordToc(blocks: HtmlBlock[]): WordToc | undefined {
  for (let i = 0; i < blocks.length; i += 1) {
    if (!isEntryLine(blocks[i])) continue;

    const lines = [blocks[i]];
    let end = i;
    for (let j = i + 1; j < blocks.length; j += 1) {
      if (isBlank(blocks[j])) continue;
      if (!isEntryLine(blocks[j])) break;
      lines.push(blocks[j]);
      end = j;
    }

    let before = i - 1;
    while (before >= 0 && isBlank(blocks[before])) before -= 1;
    const title = before >= 0 ? normalizeForMatch(blockText(blocks[before].html)) : "";

    // A lone link is a cross-reference, not a table of contents.
    if (lines.length < 2 || CAPTION_LIST_PATTERN.test(title) || CAPTION_LIST_PATTERN.test(normalizeForMatch(blockText(lines[0].html)))) {
      i = end;
      continue;
    }

    const entries = lines.flatMap((line) => {
      const level = /^<p class="toc-level-(\d)"/.exec(line.html)?.[1];
      return [...line.html.matchAll(LINK_PATTERN)].map(([, anchor, content]) => ({
        anchor,
        ...(level ? { level: Number(level) } : {}),
        title: titleOf(blockText(content)),
      }));
    });
    return { startIndex: TITLE_PATTERN.test(title) ? before : i, endIndex: end, entries };
  }
  return undefined;
}

/**
 * Gives each block the TOC points at the level the TOC lists it with. A
 * heading is re-levelled; a paragraph becomes a heading only when its text
 * is still the entry's, since Word leaves bookmarks behind on edited text.
 */
export function applyTocOutline(blocks: HtmlBlock[], entries: readonly WordTocEntry[]): HtmlBlock[] {
  const byAnchor = new Map(entries.map((entry) => [entry.anchor, entry]));
  return blocks.map((block) => {
    const isHeading = headingLevelOf(block.tag) !== undefined;
    if (!isHeading && block.tag !== "p") return block;

    const targets = [...block.html.matchAll(/<a id="(_Toc[^"]*)"/g)].flatMap(([, id]) => byAnchor.get(id) ?? []);
    const entry = isHeading ? targets[0] : targets.find((target) => target.title === titleOf(blockText(block.html)));
    if (entry?.level === undefined) return block;

    const tag = `h${Math.min(entry.level, 6)}`;
    const html = block.html.replace(/^<(p|h[1-6])\b[^>]*>/, `<${tag}>`).replace(/<\/(p|h[1-6])>\s*$/, `</${tag}>`);
    return { tag, html };
  });
}
