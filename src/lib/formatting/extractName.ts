/**
 * Best-effort candidate name extraction (DIO-12, tightened in DIO-83).
 *
 * In order:
 * 1. an explicit "Nome: …" line near the top;
 * 2. the first heading, else the first paragraph, when it can be a name;
 * 3. under a document title ("Curriculum Vitae - …"), the next line, when it
 *    looks like a person's name.
 *
 * A document title or section heading is never a name. Finding nothing is
 * fine: the wizard asks the student to confirm or type it.
 */

import type { ParsedDocument } from "./parseDocx.ts";
import { blockText, headingLevelOf, splitTopLevelBlocks } from "../merge/blocks.ts";
import type { HtmlBlock } from "../merge/blocks.ts";

const MAX_NAME_LENGTH = 80;
const MAX_TITLE_LENGTH = 100;
/** How far down a "Nome:" line still counts as the candidate's own. */
const LABEL_SEARCH_BLOCKS = 40;

const NAME_LABEL_PATTERN = /^nome(?: completo)?\s*:\s*(.+)$/i;
/** Ends the name when more details share its line: "Nome: X | Data de Nascimento: …". */
const FIELD_SEPARATOR_PATTERN = /[|;•]| [-–—] /;
const DOCUMENT_TITLE_PATTERN = /^curriculum vit(ae|æ|e)(?![a-z])/;

/** Matched against the accent-less, lowercased line. */
const NOT_A_NAME_PATTERNS: readonly RegExp[] = [
  /\bcurriculum\b/,
  /\b(relatorio|indice|introducao|identificacao|dados (pessoais|biograficos)|nota (previa|biografica)|agradecimentos?|dedicatoria|resumo|internato)\b/,
  /\d/,
];

export function extractCandidateName(parsed: ParsedDocument): string | undefined {
  const blocks = splitTopLevelBlocks(parsed.html);
  return (
    labelledName(parsed.html) ??
    [firstTagText(parsed.html, "h1") ?? firstTagText(parsed.html, "p")].find(isPossibleName) ??
    nameUnderTitle(blocks)
  );
}

/**
 * Drops the document's own title ("Curriculum Vitae - …") when it opens the
 * document: the generated cover and rosto already carry it (DIO-83).
 */
export function dropLeadingDocumentTitle(blocks: HtmlBlock[]): HtmlBlock[] {
  const index = blocks.findIndex((block) => blockText(block.html).length > 0 || /<(img|table)\b/i.test(block.html));
  if (index === -1 || !isDocumentTitle(blocks[index])) return blocks;
  return [...blocks.slice(0, index), ...blocks.slice(index + 1)];
}

function isDocumentTitle(block: HtmlBlock): boolean {
  if (block.tag !== "p" && block.tag !== "h1") return false;
  if (/<img\b/i.test(block.html)) return false;
  const text = blockText(block.html);
  return text.length <= MAX_TITLE_LENGTH && !text.endsWith(".") && DOCUMENT_TITLE_PATTERN.test(normalize(text));
}

function labelledName(html: string): string | undefined {
  const lines = splitTopLevelBlocks(html)
    .slice(0, LABEL_SEARCH_BLOCKS)
    // A "Nome:" line can sit in a list or table, or share a paragraph via line breaks.
    .flatMap((block) => block.html.split(/<br\s*\/?>|<\/(?:p|li|td|th)>/i));
  for (const line of lines) {
    const name = NAME_LABEL_PATTERN.exec(plainText(line))?.[1].split(FIELD_SEPARATOR_PATTERN)[0].trim();
    if (isPossibleName(name)) return name;
  }
  return undefined;
}

function nameUnderTitle(blocks: HtmlBlock[]): string | undefined {
  const written = blocks.filter((block) => blockText(block.html).length > 0);
  if (written.length < 2 || !isDocumentTitle(written[0])) return undefined;
  const next = written[1];
  if (headingLevelOf(next.tag) !== undefined) return undefined;
  // The internship or specialty often follows the name after a line break.
  const text = plainText(next.html.split(/<br\s*\/?>/i)[0]);
  return looksLikePersonName(text) && isPossibleName(text) ? text : undefined;
}

/** Two to eight capitalised words, with "de", "da", "e"… between them. */
export function looksLikePersonName(text: string): boolean {
  return /^\p{Lu}[\p{L}'’-]+( (d[aeo]s?|e|\p{Lu}[\p{L}'’-]*\.?)){1,7}$/u.test(text);
}

function isPossibleName(text: string | undefined): text is string {
  if (!text || text.length > MAX_NAME_LENGTH) return false;
  const normalized = normalize(text);
  return !NOT_A_NAME_PATTERNS.some((pattern) => pattern.test(normalized));
}

function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function firstTagText(html: string, tag: string): string | undefined {
  const match = html.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"));
  if (!match) return undefined;
  const text = plainText(match[1]);
  return text.length > 0 ? text : undefined;
}

/** Inline tags go without a gap, so a word split across runs stays one word. */
function plainText(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, ""))
    .replace(/\s+/g, " ")
    .trim();
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}
