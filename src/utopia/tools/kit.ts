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
/** A test: these inputs must give this output (or make the check return true). */
export type Check = [Inputs, Out | ((out: Out) => boolean)];
export type Tool = { id: string; name: string; summary: string; group: Group; in: Field[]; run(i: Inputs): Out | Promise<Out>; tests: Check[] };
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
export const b64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
export const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/[^A-Za-z0-9+/=]/g, "").replace(/=+$/, "").padEnd(Math.ceil(s.replace(/[^A-Za-z0-9+/]/g, "").length / 4) * 4, "=")), (c) => c.charCodeAt(0));
export const stem = (name: string) => name.replace(/\.[^.]+$/, "");
