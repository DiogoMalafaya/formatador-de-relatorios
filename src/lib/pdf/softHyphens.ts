/**
 * Drops the soft hyphens Chromium did not break a line at (DIO-87).
 *
 * The body is hyphenated with soft hyphens (formatting/typography.ts).
 * Chromium's printToPDF keeps every U+00AD in the text layer, including
 * those inside words that did not break, so a viewer's Find for "formação"
 * missed `for­ma­ção` and copied text carried invisible characters.
 *
 * Once the page is laid out at the printed width (fitToFrame), each soft
 * hyphen is checked: if the letters around it sit on the same line it was
 * not used, and it is removed. All decisions are taken before any text
 * changes, so one layout is measured. Removing a break opportunity the line
 * breaker passed over leaves every line where it was (Chromium breaks
 * greedily: body text has no `text-wrap: pretty`), so pages, the page map
 * and the Índice are unchanged. Soft hyphens at real line ends stay, so the
 * visible hyphen is still drawn.
 */

import type { Page } from "puppeteer-core";
import type { PageMargins } from "../formatting/ruleSet.ts";

const A4_WIDTH_CM = 21;

/** Call after `fitToFrame`, right before `page.pdf`. Returns how many soft hyphens were removed. */
export async function dropUnusedSoftHyphens(page: Page, margins: PageMargins): Promise<number> {
  const frameWidthCm = A4_WIDTH_CM - margins.leftCm - margins.rightCm;
  return page.evaluate((widthCm) => {
    const SOFT_HYPHEN = "\u00AD";
    const doc = globalThis.document;
    // fitToFrame's viewport is a whole number of pixels, a fraction narrower
    // than the printed frame: a line could break one opportunity earlier
    // there than in print, and the soft hyphen print uses would be dropped.
    // Measure at the exact printed width instead.
    const root = doc.documentElement;
    const previousWidth = root.style.width;
    root.style.width = `${widthCm}cm`;
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    const range = doc.createRange();

    const charRect = (node: Text, index: number): DOMRect | undefined => {
      range.setStart(node, index);
      range.setEnd(node, index + 1);
      const rects = range.getClientRects();
      return rects.length > 0 ? rects[rects.length - 1] : undefined;
    };

    // Measure everything first: changing text would invalidate the layout.
    const edits: { node: Text; keep: Set<number> }[] = [];
    for (let current = walker.nextNode(); current; current = walker.nextNode()) {
      const node = current as Text;
      const text = node.data;
      if (!text.includes(SOFT_HYPHEN)) continue;

      const keep = new Set<number>();
      for (let index = text.indexOf(SOFT_HYPHEN); index !== -1; index = text.indexOf(SOFT_HYPHEN, index + 1)) {
        const before = index > 0 ? charRect(node, index - 1) : undefined;
        const after = index + 1 < text.length ? charRect(node, index + 1) : undefined;
        // Can't tell (no neighbour in this node, nothing rendered): keep it, as before.
        if (!before || !after) {
          keep.add(index);
          continue;
        }
        // A break puts the next letter on a lower line.
        if (after.top >= before.bottom - 1) keep.add(index);
      }
      edits.push({ node, keep });
    }
    root.style.width = previousWidth;

    let removed = 0;
    for (const { node, keep } of edits) {
      let out = "";
      const text = node.data;
      for (let index = 0; index < text.length; index += 1) {
        if (text[index] === SOFT_HYPHEN && !keep.has(index)) {
          removed += 1;
          continue;
        }
        out += text[index];
      }
      node.data = out;
    }
    return removed;
  }, frameWidthCm);
}
