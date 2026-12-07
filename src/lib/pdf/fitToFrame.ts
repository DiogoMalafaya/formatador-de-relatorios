/**
 * Keeps everything inside the text frame before printing (DIO-90).
 *
 * When anything is wider than the page's content box, Chromium's printToPDF
 * scales the *whole document* down to fit it: one 12-column table or long
 * link turned 12pt body text into 8.3pt on every page. Long links and words
 * in running text wrap through CSS (styles.ts). A table's minimum width is
 * only known once it is laid out, so it is measured here and tightened until
 * it fits. Type size never changes (PRD Q9).
 */

import type { Page } from "puppeteer-core";
import type { PageMargins } from "../formatting/ruleSet.ts";

const A4_WIDTH_CM = 21;
const CSS_PX_PER_CM = 96 / 2.54;

/** Tried in order, each only on tables still too wide: less padding, then breaking inside words. */
export const TABLE_FIT_CLASSES = ["table-fit-tight", "table-fit-wrap"] as const;

/** Call after `setContent` and fonts, right before `page.pdf`. */
export async function fitToFrame(page: Page, margins: PageMargins): Promise<void> {
  // Lay out at the printed text width, so widths measured here are the printed ones.
  await page.emulateMediaType("print");
  await page.setViewport({
    width: Math.floor((A4_WIDTH_CM - margins.leftCm - margins.rightCm) * CSS_PX_PER_CM),
    height: 900,
  });
  await page.evaluate((classes) => {
    const frameRight = globalThis.document.body.getBoundingClientRect().right;
    for (const className of classes) {
      for (const table of globalThis.document.querySelectorAll("table")) {
        if (table.getBoundingClientRect().right > frameRight + 0.5) table.classList.add(className);
      }
    }
  }, TABLE_FIT_CLASSES);
}
