/**
 * A written number's digits and separators → the form `Number` reads, for both conventions: "1,234.56" and "1.234,56" → "1234.56",
 * "4,50" → "4.50". A lone comma before exactly three digits stays a thousands separator ("1,200" → "1200"; "0,125" is a decimal).
 */
export function decimalText(s: string): string {
  const c = s.lastIndexOf(","), d = s.lastIndexOf(".");
  const comma = c > d && s.indexOf(",") === c && (d >= 0 || s.length - c - 1 !== 3 || /^-?0,/.test(s));
  return comma ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
}
