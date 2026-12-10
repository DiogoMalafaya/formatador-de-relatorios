/**
 * Designed tables (DIO-48, PRD US8).
 *
 * mammoth gives us correct but bare tables: every row in the body, no header
 * semantics unless Word marked a "repeat header row", captions as loose
 * paragraphs wherever the student typed them. This pass gives the
 * stylesheet (`tableCss` in `styles.ts`) something to style:
 *
 * - A header row: Word's own `<thead>` when there is one; otherwise the
 *   first row is promoted when it clearly reads as one (see
 *   `shouldPromoteFirstRow`). `thead` repeats on every printed page.
 * - Numeric columns (`.num`, right-aligned), a bold "Total" row
 *   (`.table-total`), and short tables kept whole (`.table-keep`).
 * - Captions: a "Tabela N …" paragraph (or a Word Caption-style paragraph,
 *   `p.caption`) next to a table is moved *above* it, renumbered in document
 *   order and given an anchor id, so the two-pass render can put exact page
 *   numbers in the generated Lista de tabelas. Uncaptioned tables are not
 *   numbered: a "Tabela 3." entry with no title would tell the jury nothing.
 *   A caption Word left somewhere else is found too (DIO-93): in a title row
 *   inside the table, a few figure captions or notes above it, or run into
 *   the end of the paragraph before it. A "Quadro" title row keeps its own
 *   "Quadro N" sequence, so the "Tabela N" numbers the text refers to don't
 *   move.
 * - Legends/notes ("Legenda:", "Nota:", "Fonte:") right below a table get
 *   `.table-note`.
 *
 * Merged cells (`colspan`/`rowspan`) come through mammoth intact and are
 * re-emitted verbatim; column analysis tracks them on a grid. Tables holding
 * a nested table are already flagged as unsupported (parseDocx.ts) and are
 * left exactly as they are, captions aside.
 *
 * Like the rest of the pipeline this is a tag scan over mammoth's
 * well-formed HTML, not a DOM. Nothing is ever dropped: every cell's inner
 * HTML is re-emitted byte-identical.
 */

import { escapeHtml } from "../html.ts";
import { blockText } from "../merge/blocks.ts";
import type { HtmlBlock } from "../merge/blocks.ts";
import type { PageNumbering } from "../merge/types.ts";
import { isCaptionBlock, normalizeCaptionText, stripCaptionPrefix as stripPrefix } from "./captions.ts";
import type { NumberedCaption } from "./captions.ts";

export type TableCaption = NumberedCaption;

/** Tables with this many rows or fewer are never split across pages. */
export const SHORT_TABLE_MAX_ROWS = 12;

const DEFAULT_CAPTION_ID_PREFIX = "table-caption";

const NOTE_PATTERN = /^(legenda|nota|notas|fonte|fontes|abreviaturas)\s*[:.–—-]/;
const NUMERIC_PATTERN = /^[-+−]?\d[\d\s.,]*\s*%?$/;
const EMPTY_CELL_PATTERN = /^[-–—]?$/;
const TOTAL_PATTERN = /^(total|totais|subtotal)\b/;
const TITLE_ROW_PATTERN = /^(tabela|quadro)\s*(n\.?\s*[oº°]\.?\s*)?\d+([.-]\d+)*\s*[.:–—-]/;
/** A bold "Tabela 15:" after a line break or a run of spaces, closing a paragraph of prose. */
const TRAILING_CAPTION_PATTERN =
  /^(<p[^>]*>[\s\S]*?\S)(?:\s{3,}|\s*<br\s*\/?>\s*)(<strong>\s*(?:Tabela|Quadro)\s*\d+\s*[:.–—-][\s\S]*)<\/p>$/i;
/** Matched whatever the length: Word can run a figure's caption into the prose after it. */
const FIGURE_LEAD_PATTERN = /^(figura|fig\.|grafico|imagem)\s*\d+\s*[.:–—-]/;
/** How many figure captions or notes may sit between a caption and its table. */
const MAX_CAPTION_GAP = 3;

const normalize = normalizeCaptionText;

/**
 * Stateful across calls so caption numbers and ids run through a whole
 * merged document in order: call `designBlocks` once per part, in document
 * order.
 */
export class TableDesigner {
  readonly captions: TableCaption[] = [];
  private readonly idPrefix: string;

  constructor(options: { captionIdPrefix?: string } = {}) {
    this.idPrefix = options.captionIdPrefix ?? DEFAULT_CAPTION_ID_PREFIX;
  }

  designBlocks(input: readonly HtmlBlock[], numbering: PageNumbering): HtmlBlock[] {
    const blocks = [...input];
    // Every table's caption is found before anything is emitted: it may sit
    // several blocks above, where it would otherwise be emitted as prose.
    const found = findCaptions(blocks);
    const consumed = new Set<number>();
    for (const { index } of found.values()) if (index !== undefined) consumed.add(index);
    const out: HtmlBlock[] = [];

    for (let i = 0; i < blocks.length; i += 1) {
      if (consumed.has(i)) continue;
      const block = blocks[i];
      if (block.tag !== "table") {
        out.push(block);
        continue;
      }

      const caption = found.get(i);
      if (caption) out.push({ tag: "p", html: this.captionHtml(caption.block, numbering, caption.titleRow) });
      out.push({ tag: "table", html: designTableHtml(caption?.tableHtml ?? block.html) });

      const noteIndex = caption?.index === i + 1 ? i + 2 : i + 1;
      const note = blocks[noteIndex];
      if (!consumed.has(noteIndex) && isNote(note)) {
        out.push({ tag: "p", html: addClass(note.html, "table-note") });
        consumed.add(noteIndex);
      }
    }
    return out;
  }

  private captionHtml(block: HtmlBlock, numbering: PageNumbering, titleRow = false): string {
    const raw = blockText(block.html);
    const word = titleRow && normalize(raw).startsWith("quadro") ? "Quadro" : "Tabela";
    const number = this.captions.filter((caption) => caption.text.startsWith(`${word} `)).length + 1;
    const id = `${this.idPrefix}-${this.captions.length + 1}`;
    const rest = stripPrefix(raw, "table");
    const label = `${word} ${number}.`;
    const text = rest.length > 0 ? `${label} ${rest}` : label;
    this.captions.push({ id, number, text, numbering });
    const restHtml = rest.length > 0 ? ` ${escapeHtml(rest)}` : "";
    return `<p id="${id}" class="table-caption"><span class="table-caption-label">${label}</span>${restHtml}</p>`;
  }
}

interface FoundCaption {
  block: HtmlBlock;
  /** The block the caption was, when it was one of its own. */
  index?: number;
  /** The table without the title row the caption came from. */
  tableHtml?: string;
  titleRow?: boolean;
}

/**
 * Each table's caption, by the table's index. Trims the paragraph a trailing
 * caption is cut from, in place.
 */
function findCaptions(blocks: HtmlBlock[]): Map<number, FoundCaption> {
  const found = new Map<number, FoundCaption>();
  const taken = new Set<number>();
  const free = (index: number) => !taken.has(index) && isTableCaption(blocks[index]);

  blocks.forEach((block, i) => {
    if (block.tag !== "table") return;
    // Next to the table: above, or below when that isn't the next table's.
    const adjacent = free(i - 1) ? i - 1 : free(i + 1) && blocks[i + 2]?.tag !== "table" ? i + 1 : undefined;
    const caption =
      adjacent !== undefined
        ? { block: blocks[adjacent], index: adjacent }
        : (titleRowCaption(block.html) ?? distantCaption(blocks, i, free) ?? trailingCaption(blocks, i));
    if (!caption) return;
    found.set(i, caption);
    if (caption.index !== undefined) taken.add(caption.index);
  });
  return found;
}

/** A first row that is one cell reading "Quadro 1: …" is the table's title. */
function titleRowCaption(html: string): FoundCaption | undefined {
  if ((html.match(/<table[\s>]/gi) ?? []).length > 1) return undefined;
  const rows = parseRows(html);
  if (rows.length < 2 || rows[0].cells.length !== 1) return undefined;
  const [cell] = rows[0].cells;
  // A cell with more than the title in it would lose that to the caption.
  const paragraphs = cell.inner.split(/<\/p>/i).filter((part) => blockText(part).length > 0);
  if (cell.rowspan > 1 || paragraphs.length !== 1 || !TITLE_ROW_PATTERN.test(normalize(cell.text))) return undefined;
  const block = { tag: "p", html: `<p>${cell.inner}</p>` };
  if (!isTableCaption(block)) return undefined;
  return { block, titleRow: true, tableHtml: html.replace(/<tr(?:\s[^>]*)?>[\s\S]*?<\/tr>/i, "") };
}

/** A caption cut off from its table by figure captions or source notes. */
function distantCaption(
  blocks: HtmlBlock[],
  table: number,
  free: (index: number) => boolean,
): FoundCaption | undefined {
  for (let i = table - 1; i >= 0 && table - i <= MAX_CAPTION_GAP + 1; i -= 1) {
    if (free(i)) return { block: blocks[i], index: i };
    if (!isFigureLead(blocks[i]) && !isNote(blocks[i])) return undefined;
  }
  return undefined;
}

function trailingCaption(blocks: HtmlBlock[], table: number): FoundCaption | undefined {
  const previous = blocks[table - 1];
  const match = previous?.tag === "p" ? TRAILING_CAPTION_PATTERN.exec(previous.html.trim()) : null;
  if (!match) return undefined;
  const block = { tag: "p", html: `<p>${match[2]}</p>` };
  if (!isTableCaption(block)) return undefined;
  blocks[table - 1] = { tag: "p", html: `${match[1]}</p>` };
  return { block };
}

const isFigureLead = (block: HtmlBlock) =>
  block.tag === "p" && FIGURE_LEAD_PATTERN.test(normalize(blockText(block.html)));

const isNote = (block: HtmlBlock | undefined): block is HtmlBlock =>
  !!block && block.tag === "p" && NOTE_PATTERN.test(normalize(blockText(block.html)));

const isTableCaption = (block: HtmlBlock | undefined) => isCaptionBlock(block, "table");

/** Drops the student's own "Tabela 3 –" so ours is the only number. */
export function stripCaptionPrefix(text: string): string {
  return stripPrefix(text, "table");
}

function addClass(html: string, className: string): string {
  const open = /^<([a-z0-9]+)([^>]*)>/i.exec(html);
  if (!open) return html;
  const [whole, tag, attrs] = open;
  const classMatch = /\sclass="([^"]*)"/.exec(attrs);
  const newAttrs = classMatch
    ? attrs.replace(classMatch[0], ` class="${classMatch[1]} ${className}"`)
    : `${attrs} class="${className}"`;
  return `<${tag}${newAttrs}>${html.slice(whole.length)}`;
}

/* ------------------------------ table model ------------------------------ */

interface Cell {
  tag: "td" | "th";
  /** Original attributes (colspan/rowspan), minus any class. */
  attrs: string;
  inner: string;
  text: string;
  colspan: number;
  rowspan: number;
  /** Grid column the cell starts in. */
  col: number;
  classes: string[];
}

interface Row {
  cells: Cell[];
  header: boolean;
  classes: string[];
}

/**
 * Restyles one table's HTML. Exported for tests; `TableDesigner` is the
 * pipeline entry point.
 */
export function designTableHtml(html: string): string {
  // Nested tables are flagged unsupported upstream; the row scan below can't
  // see through them, so leave them alone rather than guess.
  if ((html.match(/<table[\s>]/gi) ?? []).length > 1) return addClass(html, "designed-table");

  const rows = parseRows(html);
  if (rows.length === 0) return addClass(html, "designed-table");

  if (!rows.some((row) => row.header) && shouldPromoteFirstRow(rows)) {
    rows[0].header = true;
    for (const cell of rows[0].cells) cell.tag = "th";
  }

  const bodyRows = rows.filter((row) => !row.header);
  for (const col of numericColumns(rows)) {
    for (const row of rows) {
      for (const cell of row.cells) {
        if (cell.col === col && cell.colspan === 1) cell.classes.push("num");
      }
    }
  }
  for (const row of bodyRows) {
    const first = row.cells.find((cell) => cell.text.length > 0);
    if (first && TOTAL_PATTERN.test(normalize(first.text))) row.classes.push("table-total");
  }

  const tableClasses = ["designed-table"];
  if (rows.length <= SHORT_TABLE_MAX_ROWS) tableClasses.push("table-keep");

  const headerRows = rows.filter((row) => row.header);
  const renderRow = (row: Row) =>
    `<tr${classAttr(row.classes)}>` +
    row.cells
      .map((cell) => {
        const scope = cell.tag === "th" && row.header ? ' scope="col"' : "";
        return `<${cell.tag}${cell.attrs}${scope}${classAttr(cell.classes)}>${cell.inner}</${cell.tag}>`;
      })
      .join("") +
    `</tr>`;

  const tableOpen = /^<table([^>]*)>/i.exec(html);
  const tableAttrs = (tableOpen?.[1] ?? "").replace(/\sclass="[^"]*"/, "");
  return (
    `<table${tableAttrs} class="${tableClasses.join(" ")}">` +
    (headerRows.length > 0 ? `<thead>${headerRows.map(renderRow).join("")}</thead>` : "") +
    `<tbody>${bodyRows.map(renderRow).join("")}</tbody>` +
    `</table>`
  );
}

function classAttr(classes: string[]): string {
  return classes.length > 0 ? ` class="${classes.join(" ")}"` : "";
}

function parseRows(html: string): Row[] {
  const rows: Row[] = [];
  // Rows inside <thead> are header rows; mammoth emits one only for Word's
  // "repeat as header row".
  const theadEnd = html.search(/<\/thead>/i);
  const rowPattern = /<tr(?:\s[^>]*)?>([\s\S]*?)<\/tr>/gi;
  const cellPattern = /<(td|th)(\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
  // Grid occupancy from rowspans: column → rows still covered.
  const covered = new Map<number, number>();

  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowPattern.exec(html)) !== null) {
    const header = theadEnd !== -1 && rowMatch.index < theadEnd;
    const cells: Cell[] = [];
    let col = 0;
    const nextFree = () => {
      while ((covered.get(col) ?? 0) > 0) col += 1;
    };
    let cellMatch: RegExpExecArray | null;
    cellPattern.lastIndex = 0;
    while ((cellMatch = cellPattern.exec(rowMatch[1])) !== null) {
      const rawAttrs = cellMatch[2] ?? "";
      const colspan = Number(/colspan="(\d+)"/i.exec(rawAttrs)?.[1] ?? 1) || 1;
      const rowspan = Number(/rowspan="(\d+)"/i.exec(rawAttrs)?.[1] ?? 1) || 1;
      nextFree();
      const cell: Cell = {
        tag: cellMatch[1].toLowerCase() as "td" | "th",
        attrs: rawAttrs.replace(/\s(class|scope)="[^"]*"/gi, ""),
        inner: cellMatch[3],
        text: blockText(cellMatch[3]),
        colspan,
        rowspan,
        col,
        classes: [],
      };
      cells.push(cell);
      if (rowspan > 1) {
        for (let c = col; c < col + colspan; c += 1) covered.set(c, rowspan);
      }
      col += colspan;
    }
    // This row consumed one row of every active rowspan (including the ones it started).
    for (const [c, remaining] of covered) {
      if (remaining <= 1) covered.delete(c);
      else covered.set(c, remaining - 1);
    }
    rows.push({ cells, header, classes: [] });
  }
  return rows;
}

/**
 * A first row reads as a header when it has no numbers in it and the table
 * is the kind that has one: three or more columns, or a numeric column below
 * it. Two-column "label | value" tables (Identificação) stay as they are —
 * a filled first row there would mislabel a datum as a heading.
 */
function shouldPromoteFirstRow(rows: Row[]): boolean {
  if (rows.length < 3) return false;
  const [first] = rows;
  if (first.cells.length === 0) return false;
  if (first.cells.some((cell) => cell.text.length === 0 || NUMERIC_PATTERN.test(cell.text))) return false;
  const columns = Math.max(...rows.map((row) => row.cells.reduce((sum, cell) => sum + cell.colspan, 0)));
  return columns >= 3 || numericColumns(rows.slice(1)).length > 0;
}

/** Grid columns whose every non-empty body cell is a number (at least one must be). */
function numericColumns(rows: Row[]): number[] {
  const body = rows.filter((row) => !row.header && !row.classes.includes("table-total"));
  const stats = new Map<number, { numeric: number; other: number }>();
  for (const row of body) {
    for (const cell of row.cells) {
      if (cell.colspan !== 1) continue;
      const entry = stats.get(cell.col) ?? { numeric: 0, other: 0 };
      if (NUMERIC_PATTERN.test(cell.text)) entry.numeric += 1;
      else if (!EMPTY_CELL_PATTERN.test(cell.text)) entry.other += 1;
      stats.set(cell.col, entry);
    }
  }
  return [...stats]
    .filter(([, entry]) => entry.numeric > 0 && entry.other === 0)
    .map(([col]) => col)
    .sort((a, b) => a - b);
}
