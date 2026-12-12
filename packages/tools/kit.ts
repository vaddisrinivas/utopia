// Every tool is plain TypeScript that runs on the device: inputs in, a result out. No servers, no engines.
// Each tool lists its inputs (so its app's form is generated) and its own tests (so it only ships if it works).

/** A file going in or out of a tool. */
export type Bytes = { name: string; mime: string; data: Uint8Array };
export type Field = {
  name: string;
  label?: string;
  /** text: one line · long: paragraph · number · choice (options) · bool · secret · file · files */
  kind?: "text" | "long" | "number" | "choice" | "bool" | "secret" | "file" | "files";
  options?: string[];
  value?: string | number | boolean;
  /** for files: what the picker should offer, e.g. "image/*", "application/pdf" */
  accept?: string;
  hint?: string;
  /** a file field the tool can run without */
  optional?: boolean;
};
/** What a tool returns: text, a number, a file (or files), or any JSON (shown pretty-printed). */
export type Out = string | number | boolean | Bytes | Bytes[] | { [k: string]: unknown } | unknown[];
export type Inputs = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
/** A test: these inputs must give this output (or make the check return true). Inputs, output and check may be async (fixtures built by libraries). */
export type Check = [Inputs | Promise<Inputs>, Out | Promise<Out> | ((out: Out) => boolean | Promise<boolean>)];
export type Tool = { id: string; name: string; summary: string; group: Group; in: Field[]; run(i: Inputs): Out | Promise<Out>; tests: Check[] };
/** What the app needs to show a tool, without its code (packages/tools/list.json). */
export type ToolInfo = Pick<Tool, "id" | "name" | "summary" | "group" | "in">;
export type Group = "text" | "data" | "dev" | "encode" | "crypto" | "number" | "time" | "image" | "pdf" | "files" | "audio" | "design" | "business" | "network";

export const tool = (t: Tool) => t;
export const isBytes = (v: unknown): v is Bytes => !!v && typeof v === "object" && (v as Bytes).data instanceof Uint8Array;

// Small helpers tools share.
export const utf8 = (s: string) => new TextEncoder().encode(s);
export const str = (b: Uint8Array) => new TextDecoder().decode(b);
export const file = (name: string, data: Uint8Array | string, mime = "application/octet-stream"): Bytes => ({ name, mime, data: typeof data === "string" ? utf8(data) : data });
export const lines = (s: string) => String(s ?? "").split(/\r?\n/);
export const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export const unhex = (s: string) => { const t = s.replace(/[^0-9a-f]/gi, ""); return Uint8Array.from({ length: t.length >> 1 }, (_, i) => parseInt(t.slice(i * 2, i * 2 + 2), 16)); };
export { b64, unb64 } from "../../src/utopia/toolhost";
export const stem = (name: string) => name.replace(/\.[^.]+$/, "");
export const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
export const localName = (n: string) => n.replace(/^[^:]*:/, "");
export const le16 = (d: Uint8Array, i: number) => d[i] | (d[i + 1] << 8);
export const le32 = (d: Uint8Array, i: number) => (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0;
export const near = (x: number, y: number, tol: number) => Math.abs(x - y) <= tol;
export const be16 = (d: Uint8Array, i: number) => (d[i] << 8) | d[i + 1];
export const be32 = (d: Uint8Array, i: number) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
export const tag4 = (d: Uint8Array, i: number) => String.fromCharCode(d[i], d[i + 1], d[i + 2], d[i + 3]);
export const S = (i: Inputs, k = "text") => String(i[k] ?? "");
