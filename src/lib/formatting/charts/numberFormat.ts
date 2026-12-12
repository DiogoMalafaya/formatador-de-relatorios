/**
 * The few Excel number formats chart labels use, in pt-PT (decimal comma,
 * space as the thousands separator). `General`, `0`, `0.0`, `#,##0`, `0%`,
 * `0.0%`, and `positive;negative` sections (a population pyramid's
 * `#,##0;#,##0` shows negative bars without the minus sign). Anything else
 * falls back to General.
 */

export function formatChartNumber(value: number, formatCode: string | undefined): string {
  const sections = splitSections(formatCode ?? "General");
  const negative = value < 0;
  // A second section formats negatives; it prints a minus only if it has one.
  const section = negative && sections.length > 1 ? sections[1] : sections[0];
  const magnitude = negative && sections.length > 1 ? Math.abs(value) : value;
  return formatSection(magnitude, section);
}

function splitSections(code: string): string[] {
  const sections: string[] = [];
  let current = "";
  let quoted = false;
  for (const char of code) {
    if (char === '"') quoted = !quoted;
    if (char === ";" && !quoted) {
      sections.push(current);
      current = "";
    } else current += char;
  }
  sections.push(current);
  return sections;
}

function formatSection(value: number, rawSection: string): string {
  // Colours ([Red]), conditions and literal text are dropped; only the digits matter here.
  const section = rawSection.replace(/\[[^\]]*\]/g, "").replace(/"[^"]*"/g, "").replace(/\\./g, "").trim();
  if (section === "" || /^general$/i.test(section)) return formatGeneral(value);
  const percent = section.includes("%");
  const digits = /[0#?][0#?,]*(?:\.([0#?]+))?/.exec(section);
  if (!digits) return formatGeneral(value);
  const decimals = digits[1]?.length ?? 0;
  const grouped = /[0#?],[0#?]/.test(digits[0]);
  const scaled = percent ? value * 100 : value;
  const prefix = section.slice(0, digits.index).replace(/[%]/g, "");
  const minus = scaled < 0 && !prefix.includes("-") ? "-" : "";
  const body = formatFixed(Math.abs(scaled), decimals, grouped);
  return `${minus}${prefix.replace(/[^-+(]/g, "")}${body}${percent ? "%" : ""}`;
}

function formatGeneral(value: number): string {
  if (Number.isInteger(value)) return formatFixed(Math.abs(value), 0, false, value < 0);
  const rounded = Number(value.toPrecision(10));
  const [, fraction = ""] = String(Math.abs(rounded)).split(".");
  return formatFixed(Math.abs(rounded), Math.min(fraction.length, 9), false, value < 0);
}

function formatFixed(value: number, decimals: number, grouped: boolean, negative = false): string {
  const [whole, fraction] = value.toFixed(decimals).split(".");
  const wholeText = grouped ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, " ") : whole;
  return `${negative ? "-" : ""}${wholeText}${fraction ? `,${fraction}` : ""}`;
}
