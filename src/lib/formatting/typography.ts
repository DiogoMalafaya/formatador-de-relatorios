/**
 * Body typography (DIO-52, PRD US9).
 *
 * Gives the student's prose the rhythm of a designed document instead of a
 * Word default: justified, hyphenated paragraphs, a small gap between
 * paragraphs instead of a blank line, lists without gaps between items, and
 * "Label: value" lines with a bold label.
 *
 * None of this touches the font size or the line spacing, which explicit
 * profiles fix (MFR 12pt/1.5, Pediatria 10pt/1.5). Paragraph gaps aren't
 * line spacing, so they are free under every profile.
 *
 * Hyphenation is done here, with soft hyphens from TeX's Portuguese
 * patterns, rather than with CSS `hyphens: auto`. Chromium's automatic
 * hyphenation depends on the platform: macOS hyphenates Portuguese, Linux
 * Chromium needs a dictionary that serverless Chromium doesn't ship. That
 * would make production output differ from a Mac render, and justified
 * lines would move between machines. Soft hyphens break the same way
 * everywhere.
 *
 * CVs quote English too: article titles in the references, congress
 * names, abstracts. Portuguese patterns break English words in places no
 * English reader expects ("pa-ti-ents"), so each sentence is checked for
 * its language first (DIO-101) and English sentences get TeX's English
 * (US) patterns. See `languageOf`.
 *
 * Only the student's own prose is touched: classless `<p>` and `<li>`,
 * outside tables and headings. Everything the pipeline generates (cover,
 * rosto, Índice, captions, glossary) carries a class, or is added after
 * this runs, so it keeps its own layout.
 */

import createHyphenator from "hyphen";
import ptPatterns from "hyphen/patterns/pt.js";
import enPatterns from "hyphen/patterns/en-us.js";

const SOFT_HYPHEN = "­";

/** Space after a paragraph: PRD US9 asks for ~0.4–0.6em instead of a blank line. */
export const PARAGRAPH_GAP_EM = 0.5;

/** Shortest word that gets break points, and the shortest fragment left on either side. */
const MIN_WORD_LENGTH = 6;
const MIN_PREFIX = 2;
const MIN_SUFFIX = 3;

export type ProseLanguage = "pt" | "en";

/*
 * Language detection (DIO-101). Function words decide, not a dictionary:
 * they are short, frequent, and almost never shared between the two
 * languages. Words both languages use ("a", "as", "se" vs "is") are left
 * out. A word with a Portuguese-only letter (ã, ç, é, …) counts as a
 * Portuguese cue too, which catches titles with no function words at all.
 */
const ENGLISH_WORDS = new Set([
  "the", "of", "and", "with", "for", "from", "in", "on", "is", "are", "was", "were",
  "be", "been", "by", "an", "at", "or", "that", "this", "these", "those", "which",
  "their", "its", "into", "than", "after", "before", "between", "during", "versus",
  "vs", "not", "but", "what", "how", "when", "who", "our", "we", "it", "has", "have",
  "can", "should", "does", "do", "among", "about", "through", "without", "under",
]);
const PORTUGUESE_WORDS = new Set([
  "de", "da", "do", "das", "dos", "e", "em", "no", "na", "nos", "nas", "num", "numa",
  "com", "para", "por", "pelo", "pela", "pelos", "pelas", "um", "uma", "uns", "umas",
  "o", "os", "ao", "aos", "à", "às", "que", "não", "ou", "mas", "entre", "sobre",
  "após", "durante", "sem", "seu", "sua", "seus", "suas", "foi", "são", "é", "como",
  "também", "doentes", "doente",
]);
const PORTUGUESE_LETTERS = /[ãõçáéíóúâêôàü]/i;

interface LanguageCues {
  en: number;
  pt: number;
}

function languageCues(text: string): LanguageCues {
  const cues = { en: 0, pt: 0 };
  for (const [word] of text.matchAll(/\p{L}+/gu)) {
    const lower = word.toLowerCase();
    if (ENGLISH_WORDS.has(lower)) cues.en += 1;
    else if (PORTUGUESE_WORDS.has(lower) || PORTUGUESE_LETTERS.test(lower)) cues.pt += 1;
  }
  return cues;
}

/**
 * The language a stretch of text is written in, or `undefined` when it
 * carries fewer than `minCues` cues or the cues tie. English needs a strict
 * majority: Portuguese is the product's language, so a doubtful stretch
 * stays Portuguese.
 */
export function languageOf(text: string, minCues = 2): ProseLanguage | undefined {
  const { en, pt } = languageCues(text);
  if (en + pt < minCues) return undefined;
  if (en > pt) return "en";
  if (pt > en) return "pt";
  return undefined;
}

const hyphenators: Partial<Record<ProseLanguage, (text: string) => string>> = {};

function hyphenatorFor(language: ProseLanguage): (text: string) => string {
  return (hyphenators[language] ??= createHyphenator(language === "en" ? enPatterns : ptPatterns, {
    hyphenChar: SOFT_HYPHEN,
    minWordLength: MIN_WORD_LENGTH,
  }));
}

function hyphenateWord(word: string, language: ProseLanguage): string {
  const parts = hyphenatorFor(language)(word).split(SOFT_HYPHEN);
  if (parts.length < 2) return word;

  // TeX's patterns allow a 1-letter fragment ("a-bri-go"); typesetting
  // convention doesn't, so breaks too close to either end are dropped.
  let out = "";
  let consumed = 0;
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (index > 0) {
      const remaining = word.length - consumed;
      if (consumed >= MIN_PREFIX && remaining >= MIN_SUFFIX) out += SOFT_HYPHEN;
    }
    out += part;
    consumed += part.length;
  }
  return out;
}

function hyphenateWords(text: string, language: ProseLanguage): string {
  return text.replace(/\S+/g, (token) => {
    if (/[@/\\\d_]|www\.|&#?\w+;/.test(token)) return token;
    return token.replace(/\p{L}+/gu, (word) => {
      if (word.length < MIN_WORD_LENGTH) return word;
      if (word[0] !== word[0].toLowerCase()) return word;
      return hyphenateWord(word, language);
    });
  });
}

/**
 * Sentence boundaries: after closing punctuation followed by a space ("3.5"
 * stays whole), and around a quotation, so an English title quoted in a
 * Portuguese sentence is judged on its own.
 */
const SENTENCE_BREAK = /(?<=[.;:!?])(?=\s)|(?=[«“])|(?<=[»”])/;

/**
 * Soft hyphens into one run of text (no tags). Capitalised words are left
 * alone, which spares names, acronyms and institutions; so are tokens that
 * look like an address, an e-mail or carry digits.
 *
 * Each sentence is hyphenated in its own language when it carries enough
 * cues to tell (an English article title inside a Portuguese reference),
 * and in `fallback` otherwise: the language of the surrounding paragraph.
 */
export function hyphenateText(text: string, fallback: ProseLanguage = "pt"): string {
  return text
    .split(SENTENCE_BREAK)
    .map((segment) => hyphenateWords(segment, languageOf(segment) ?? fallback))
    .join("");
}

/** The text content of the element whose opening tag ends at `from`. */
function elementText(html: string, from: number, name: string): string {
  const pattern = new RegExp(TAG_PATTERN.source, "g");
  pattern.lastIndex = from;
  let depth = 1;
  let text = "";
  let cursor = from;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) !== null) {
    text += html.slice(cursor, match.index) + " ";
    cursor = pattern.lastIndex;
    const [, slash, rawName, attrs] = match;
    if (rawName.toLowerCase() !== name || /\/\s*$/.test(attrs)) continue;
    depth += slash ? -1 : 1;
    if (depth === 0) return text;
  }
  return text + html.slice(cursor);
}

const TAG_PATTERN = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/g;
const VOID_ELEMENTS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "param", "source", "track", "wbr",
]);
/** Text under any of these is never hyphenated. */
const NO_HYPHENATION = new Set(["table", "h1", "h2", "h3", "h4", "h5", "h6", "pre", "code", "a", "script", "style", "nav", "dl"]);

/**
 * Soft hyphens into the text of the student's prose. A tag scan, like the
 * rest of the pipeline: mammoth's HTML is well-formed.
 */
export function hyphenateProse(html: string): string {
  const stack: { name: string; prose: boolean; blocked: boolean; language: ProseLanguage }[] = [];
  const pattern = new RegExp(TAG_PATTERN.source, "g");
  let out = "";
  let cursor = 0;
  let match: RegExpExecArray | null;

  const flushText = (end: number) => {
    const text = html.slice(cursor, end);
    const top = stack[stack.length - 1];
    out += top && top.prose && !top.blocked ? hyphenateText(text, top.language) : text;
  };

  while ((match = pattern.exec(html)) !== null) {
    flushText(match.index);
    out += match[0];
    cursor = pattern.lastIndex;

    const [, slash, rawName, attrs] = match;
    const name = rawName.toLowerCase();
    if (VOID_ELEMENTS.has(name) || /\/\s*$/.test(attrs)) continue;

    if (slash) {
      // Pop up to and including the matching element.
      for (let index = stack.length - 1; index >= 0; index -= 1) {
        if (stack[index].name === name) {
          stack.length = index;
          break;
        }
      }
      continue;
    }

    const parent = stack[stack.length - 1];
    const classless = !/\sclass\s*=/.test(attrs);
    const opensProse = (name === "p" || name === "li") && classless;
    // A paragraph or list item takes the language most of its text is in;
    // inline elements (and a doubtful paragraph) inherit it.
    const inherited = parent?.language ?? "pt";
    const language = opensProse
      ? (languageOf(elementText(html, cursor, name), 1) ?? inherited)
      : inherited;
    stack.push({
      language,
      name,
      // A classed <p> (caption, figure) inside a list item stops being prose.
      prose: opensProse || (parent?.prose === true && name !== "p" && name !== "li"),
      // A classed element inside prose is generated (the omitted-image
      // placeholder, a caption label): its text stays as written.
      blocked: NO_HYPHENATION.has(name) || (!classless && !opensProse) || parent?.blocked === true,
    });
  }
  flushText(html.length);
  return out;
}

/*
 * "Label: value" lines — Identificação ("Nome: …", "Data de nascimento: …")
 * and course entries ("Local: …", "Duração: …").
 *
 * The label is short (≤ 5 words, ≤ 40 characters), capitalised, has no
 * digits or commas, and is followed by a value on the same line. A single
 * line like that can just as well be prose ("Realizei as seguintes
 * atividades: …"), so a label is only bolded in a run of at least two
 * consecutive such lines, which is what a field block looks like.
 */
const LABEL_LINE = /^(\s*)([A-ZÀ-ÖØ-Ý][^:<>,;.!?\d]{0,38}[^\s:<>,;.!?\d]):(?=\s+\S)/;
const MAX_LABEL_WORDS = 5;
const MIN_RUN = 2;

function labelOf(openTag: string, content: string): RegExpExecArray | null {
  if (openTag !== "<p>" && openTag !== "<li>") return null;
  const match = LABEL_LINE.exec(content);
  if (!match) return null;
  if (match[2].trim().split(/\s+/).length > MAX_LABEL_WORDS) return null;
  return match;
}

/** Bolds the label in runs of "Label: value" paragraphs or list items. */
export function boldFieldLabels(html: string): string {
  // Each candidate element: a classless <p>/<li> whose content starts with text.
  const element = /(<(p|li)>)([^<]*)/g;
  const candidates: { index: number; length: number; open: string; leading: string; label: RegExpExecArray | null; end: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = element.exec(html)) !== null) {
    candidates.push({
      index: match.index,
      length: match[0].length,
      open: match[1],
      leading: match[3],
      label: labelOf(match[1], match[3]),
      end: html.indexOf(`</${match[2]}>`, match.index),
    });
  }

  // Two label lines form a run when nothing but whitespace or the
  // previous element's closing tag sits between them.
  const runId: number[] = [];
  let current = -1;
  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index];
    if (!candidate.label) {
      runId.push(-1);
      continue;
    }
    const previous = candidates[index - 1];
    const adjacent =
      previous?.label &&
      runId[index - 1] >= 0 &&
      previous.end >= 0 &&
      /^<\/(p|li)>\s*$/.test(html.slice(previous.end, candidate.index));
    if (!adjacent) current = index;
    runId.push(current);
  }
  const runSize = new Map<number, number>();
  for (const id of runId) if (id >= 0) runSize.set(id, (runSize.get(id) ?? 0) + 1);

  let out = "";
  let cursor = 0;
  candidates.forEach((candidate, index) => {
    const id = runId[index];
    if (id < 0 || (runSize.get(id) ?? 0) < MIN_RUN || !candidate.label) return;
    const [whole, space, label] = candidate.label;
    const contentStart = candidate.index + candidate.open.length;
    out += html.slice(cursor, contentStart);
    out += `${space}<strong class="field-label">${label}:</strong>`;
    cursor = contentStart + whole.length;
  });
  return out + html.slice(cursor);
}

/** Bold labels, then soft hyphens: the order keeps labels intact as matched. */
export function applyBodyTypography(html: string): string {
  return hyphenateProse(boldFieldLabels(html));
}

/**
 * The CSS half. Selectors sit inside `:where()` so they carry no
 * specificity: any classed or contextual rule (table cells, captions, the
 * cover, the Índice) overrides them without having to know they exist.
 */
export const BODY_TYPOGRAPHY_CSS = `
:where(p:not([class]), li:not([class])) {
  text-align: justify;
  hyphens: manual;
}
:where(p:not([class])) { margin: 0 0 ${PARAGRAPH_GAP_EM}em; }
:where(ul:not([class]), ol:not([class])) { margin: 0 0 ${PARAGRAPH_GAP_EM}em; padding-left: 1.5em; }
:where(li:not([class])) { margin: 0; }
:where(li:not([class])) > :where(p:not([class])) { margin: 0; }
:where(li:not([class])) > :where(ul, ol) { margin: 0; }
/* Cells keep their own alignment (left, or right for numbers). */
:where(td, th) :where(p, li) { text-align: inherit; }
.field-label { font-weight: bold; }
`.trim();
