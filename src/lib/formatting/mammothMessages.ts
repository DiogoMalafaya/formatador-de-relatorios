/**
 * Turns mammoth's conversion messages into the pt-PT details of
 * `unsupported-structure` warnings (DIO-97).
 *
 * mammoth reports, in English, everything it didn't map: every Word style
 * outside our style map ("Normal (Web)", "Body Text"), and every XML element
 * it skipped (a VML shape's `o:lock`). Passed through raw, a real CV showed a
 * dozen of those as "confirm before you continue" items the student could do
 * nothing about. Most of them change nothing in the output: an unmapped
 * paragraph style still renders as a paragraph, which the rule set restyles
 * anyway, and the skipped VML parts are drawing attributes, not text.
 *
 * So: messages that cannot change the output are dropped, the rest become
 * one pt-PT detail per kind (counted, not repeated), each saying what to
 * check. Never quotes document text or style names: warnings can reach logs,
 * and a style name means nothing to the student.
 */

type Category = "element" | "symbol" | "table-merge" | "image";

/**
 * VML and legacy Office drawing namespaces. mammoth reads a shape's text box
 * (`v:textbox`) and its image (`v:imagedata`) but reports the rest of the
 * shape's children (`o:lock`, `v:stroke`, `v:path`, `w10:wrap`, …) as
 * ignored. They describe how the shape is drawn, not what it says.
 *
 * mammoth only shortens namespaces it has a prefix for: VML comes out as `v:`
 * and the Word VML namespace (`w10` in the XML) as `office-word:`, but the
 * Office namespace has no prefix, so `o:lock` is reported with its full URI,
 * `{urn:schemas-microsoft-com:office:office}lock`. Both spellings are matched,
 * so a later mammoth that adds the prefix changes nothing.
 */
const DRAWING_ONLY_ELEMENT =
  /^(?:(?:o|v|w10|office-word):|\{urn:schemas-microsoft-com:(?:vml|office:office|office:word)\})/;

/** WordArt keeps its text in an attribute of `v:textpath`: skipping it loses text. */
const TEXT_BEARING_DRAWING_ELEMENTS = new Set(["v:textpath"]);

/** Word bookkeeping markers with no content of their own. */
const MARKER_ELEMENTS = new Set([
  "w:permStart",
  "w:permEnd",
  "w:moveFromRangeStart",
  "w:moveFromRangeEnd",
  "w:moveToRangeStart",
  "w:moveToRangeEnd",
  "w:customXmlInsRangeStart",
  "w:customXmlInsRangeEnd",
  "w:customXmlDelRangeStart",
  "w:customXmlDelRangeEnd",
]);

const IGNORED_ELEMENT = /^An unrecognised element was ignored: (\S+)/;

/** `null` when the message can't change the output and isn't worth the student's attention. */
export function categoriseMammothWarning(message: string): Category | null {
  // Unmapped styles render as plain paragraphs/runs, which the rule set restyles.
  if (/^Unrecognised (?:paragraph|run|table) style:/.test(message)) return null;
  if (/style with ID .* was referenced but not defined in the document$/.test(message)) return null;
  // Column and text-wrapping breaks: the text is reflowed to the norm's layout anyway.
  if (/^Unsupported break type:/.test(message)) return null;

  const ignored = IGNORED_ELEMENT.exec(message);
  if (ignored) {
    const name = ignored[1];
    if (MARKER_ELEMENTS.has(name)) return null;
    if (DRAWING_ONLY_ELEMENT.test(name) && !TEXT_BEARING_DRAWING_ELEMENTS.has(name)) return null;
    return "element";
  }
  if (/^A w:sym element with an unsupported character was ignored/.test(message)) return "symbol";
  if (/cell merging may be incorrect$/.test(message)) return "table-merge";
  if (
    /^Could not find image file/.test(message) ||
    /^A v:imagedata element without a relationship ID was ignored/.test(message) ||
    /^Image of type .* is unlikely to display/.test(message)
  ) {
    return "image";
  }
  // Anything mammoth adds in a later version: surface it, never in English.
  return "element";
}

function describe(category: Category, count: number): string {
  const one = count === 1;
  switch (category) {
    case "element":
      return one
        ? "um elemento do Word que não conseguimos converter; confirma na pré-visualização que não falta texto"
        : `${count} elementos do Word que não conseguimos converter; confirma na pré-visualização que não falta texto`;
    case "symbol":
      return one
        ? "um símbolo especial que não conseguimos converter; confirma na pré-visualização que não falta nenhum símbolo"
        : `${count} símbolos especiais que não conseguimos converter; confirma na pré-visualização que não falta nenhum símbolo`;
    case "table-merge":
      return one
        ? "uma tabela com células unidas que pode ter ficado desalinhada; confirma-a na pré-visualização"
        : `${count} tabelas com células unidas que podem ter ficado desalinhadas; confirma-as na pré-visualização`;
    case "image":
      return one
        ? "uma imagem que não conseguimos ler; confirma na pré-visualização se faz falta"
        : `${count} imagens que não conseguimos ler; confirma na pré-visualização se fazem falta`;
  }
}

/** mammoth's warning messages → at most one pt-PT detail per kind, in a stable order. */
export function summariseMammothWarnings(messages: readonly string[]): string[] {
  const counts = new Map<Category, number>();
  for (const message of messages) {
    const category = categoriseMammothWarning(message);
    if (category) counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  const order: Category[] = ["element", "symbol", "table-merge", "image"];
  return order.filter((category) => counts.has(category)).map((category) => describe(category, counts.get(category)!));
}
