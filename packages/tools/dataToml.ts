// TOML 1.0 via smol-toml, plus a comment-keeping line formatter.
import { UserError } from "@utopia/util/say";
import { parse, stringify, TomlDate, TomlError } from "smol-toml";
import { isObj, type Json } from "./dataLib";

type Tbl = Record<string, Json>;
const DT = /^(\d{4}-\d{2}-\d{2})([Tt ](\d{2}:\d{2}:\d{2}(\.\d+)?)(Z|z|[+-]\d{2}:\d{2})?)?$|^\d{2}:\d{2}:\d{2}(\.\d+)?$/;

/** TOML → JSON; dates and times become ISO text. */
export function parseToml(src: string): Tbl {
  const fromToml = (v: unknown): Json => v instanceof TomlDate ? v.toISOString().replace(/\.000(?=$|Z|[+-])/, "") : Array.isArray(v) ? v.map(fromToml) : isObj(v as Json) ? Object.fromEntries(Object.entries(v as Tbl).map(([k, x]) => [k, fromToml(x)])) : (v as Json);
  try { return fromToml(parse(String(src ?? ""))) as Tbl; }
  catch (e) { if (!(e instanceof TomlError)) throw e; throw new UserError("TOML error at line {a0}, column {a1}: {a2}", { a0: e.line, a1: e.column, a2: e.message.replace(/^Invalid TOML document: /, "").split("\n")[0] }); }
}

/** JSON object → TOML document. Tables become [sections], arrays of objects [[sections]]; date-like text becomes TOML dates. */
export function toToml(v: Json): string {
  if (!isObj(v)) throw new UserError("TOML needs an object at the top level");
  const toTomlVal = (x: Json): unknown => {
    if (x === null) throw new UserError("TOML has no null; remove or replace null values");
    return typeof x === "string" && DT.test(x) ? new TomlDate(x) : Array.isArray(x) ? x.map(toTomlVal) : isObj(x) ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, toTomlVal(y)])) : x;
  };
  return stringify(toTomlVal(v)).replace(/\n*$/, "\n");
}

/** Tidy TOML text line by line: spacing around =, table headers, blank line before tables, no trailing spaces. */
export function formatToml(src: string): string {
  const text = String(src ?? "").replace(/\r\n/g, "\n");
  parseToml(text);
  const out: string[] = [];
  let multi: string | null = null;
  for (const raw of text.split("\n")) {
    if (multi) { out.push(raw); if (raw.split(multi).length % 2 === 0) multi = null; continue; }
    let line = raw.trim();
    const h = /^\[\[?\s*([^\]]*?)\s*\]\]?(\s*#.*)?$/.exec(line);
    if (h && line.startsWith("[")) {
      const dbl = line.startsWith("[[");
      line = `${dbl ? "[[" : "["}${h[1].split(/\s*\.\s*/).join(".")}${dbl ? "]]" : "]"}${h[2] ? " " + h[2].trim() : ""}`;
      while (out.length && out[out.length - 1] === "") out.pop();
      if (out.length) out.push("");
    } else if (!line.startsWith("#")) {
      const m = /^((?:"(?:[^"\\]|\\.)*"|'[^']*'|[A-Za-z0-9_\-. \t])+?)\s*=\s*(.*)$/.exec(line);
      if (m) line = `${m[1].split(/\s*\.\s*/).join(".")} = ${m[2]}`;
      for (const q of ['"""', "'''"]) if (line.split(q).length === 2) multi = q;
    }
    if (line === "" && out[out.length - 1] === "") continue;
    out.push(line);
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  while (out.length && out[0] === "") out.shift();
  return out.join("\n") + "\n";
}
