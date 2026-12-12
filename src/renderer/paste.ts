// Structured paste (U027): several lines or a spreadsheet selection pasted into a field is offered as rows, not squashed into one value.
export type Pasted = { count: number; kind: "lines" | "table"; rows: string[] | string[][] };
/** Null for a paste that is one line (it goes in the field as usual). Tabs make a table (a copied spreadsheet range); otherwise each non-empty line is an item. Bullets and numbering are dropped from lines. */
export function parsePaste(text: string): Pasted | null {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const real = lines.filter((l) => l.trim());
  if (real.length < 2) return null;
  if (real.some((l) => l.includes("\t"))) { const rows = real.map((l) => l.split("\t").map((c) => c.trim())); return { count: rows.length, kind: "table", rows }; }
  const rows = real.map((l) => l.trim().replace(/^(?:[-*•–]|\d+[.)])\s+/, ""));
  return { count: rows.length, kind: "lines", rows };
}
