import { LIMITS } from "@utopia/runtime/package";
import { parseJson } from "@utopia/util/json";
import { UserError } from "@utopia/util/say";
import { directLink } from "./sharing";

/** What a person can do about a refused open/add/join; the screen draws one button per fix. */
export type Fix = "retry-direct" | "trim" | "sample" | "copy";
/** What the doctor was handed: the text it read (if any), where it came from, the size, and the error the road in threw. */
export type Seen = { text?: string; bytes?: number; source?: string; error?: unknown };
/** `saw` and `rule` are UserErrors (English template + values) so the screen localizes them with `said`; `fixes` are the buttons that apply. */
export type Diagnosis = { saw: UserError; rule: UserError; fixes: Fix[]; link?: string };

const host = (s?: string) => { try { return s ? new URL(s).host : ""; } catch { return ""; } };
const kb = (n: number) => Math.round(n / 1024);
/** Newer engines say `Unexpected token 'X', ..."context" is not valid JSON` without a position: the context starts 10 characters before the token (or at the text's start, with no leading dots). */
const snippetAt = (msg: string, text: string) => {
  const m = /^Unexpected token '(.)', (\.\.\.)?"([^]*)" is not valid JSON$/.exec(msg);
  if (!m) return undefined;
  const start = text.indexOf(m[3]);
  return start < 0 ? undefined : String(start + (m[2] ? Math.min(10, m[3].length - 1) : Math.max(0, m[3].indexOf(m[1]))));
};

/** Where JSON.parse stopped: older engines say "position N"; newer ones quote `Unexpected token 'X', "...context..." is not valid JSON` (10 characters before the token). */
const jsonPosition = (text: string, msg: string): string | undefined => {
  const p = /position (\d+)/.exec(msg)?.[1];
  if (p) return p;
  const m = /token '(.)', ("?)(\.\.\.)?"?([\s\S]*?)(\.\.\.)?" is not valid JSON/.exec(msg);
  if (!m) return undefined;
  const start = text.indexOf(m[4]);
  return start < 0 ? undefined : String(start + (m[3] ? 10 : Math.max(0, m[4].indexOf(m[1]))));
};

/** Pure: what was read, which rule refused it, which fixes apply. Order: size, kind (page, archive, picture), damaged JSON, blocked address, then the error's own words. */
export const diagnose = (s: Seen): Diagnosis => {
  const text = s.text ?? "", head = text.trimStart().slice(0, 16), bytes = s.bytes ?? text.length, from = host(s.source);
  const err = s.error instanceof UserError ? s.error : s.error instanceof Error ? new UserError(s.error.message) : undefined;
  const kind = !text && !s.bytes ? "empty" : head.startsWith("<") ? "web page" : text.startsWith("PK") ? "zip archive" : /^(\u0089PNG|�?PNG|GIF8|ÿØ)/.test(text) ? "image" : /^[{[]/.test(head) ? "JSON" : /^[\w"'-]+\s*:/m.test(head) ? "YAML" : "text";
  const saw = new UserError("{kind}, {kb} KB{from}", { kind, kb: kb(bytes), from: from ? ` from ${from}` : "" });
  const fix = (rule: UserError, fixes: Fix[] = []): Diagnosis => ({ saw, rule, fixes: [...fixes, "copy"], ...(s.source && directLink(s.source) !== s.source ? { link: directLink(s.source) } : {}) });
  if (bytes > LIMITS.fileKB * 1024) return fix(new UserError("Over the size limit: {kb} KB, the limit is {max} KB", { kb: kb(bytes), max: LIMITS.fileKB }), kind === "JSON" && head.startsWith("[") ? ["trim"] : []);
  if (kind === "web page") return fix(new UserError("A web page, not an app file: the address gave a page, so no app was found in it"), s.source && directLink(s.source) !== s.source ? ["retry-direct"] : []);
  if (kind === "zip archive" || kind === "image") return fix(new UserError("Wrong format: a {kind} is not an app file; apps are .utopia.json or .utopia.yaml", { kind }));
  if (kind === "JSON") {
    try { parseJson(text); } catch (e) {
      const at = jsonPosition(text, (e as Error).message);
      return fix(new UserError(at ? "Damaged JSON at position {at} (line {line})" : "Damaged JSON", { at: at ?? "", line: at ? text.slice(0, Number(at)).split("\n").length : "" }));
    }
    if (head.startsWith("[")) return fix(new UserError("A bare list, not an app: an app file is an object with a name and screens"), ["sample"]);
  }
  if (err && (err.message.includes("blocks it") || err.message.includes("said "))) return fix(new UserError("The address could not be read from here: {why}", { why: err.message }), s.source && directLink(s.source) !== s.source ? ["retry-direct"] : []);
  return fix(err ?? new UserError("No rule named: the file was read but not accepted"));
};
