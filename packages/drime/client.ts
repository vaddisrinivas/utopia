import { shortId } from "@utopia/util/id";
// The few Drime routes the store uses (documented ones, packages/drime/openapi.yaml), over plain fetch. Not the owner's
// drime-toolkit SDK: its upload wraps bytes in a Blob, which React Native can't make (and Drime runs on phones only).
import { netFetch } from "@utopia/net/fetch";
const fetch = netFetch("drime");
export const BASE = "https://app.drime.cloud/api/v1";
export type FileEntry = { id: number; name: string; type: string; hash?: string; parent_id?: number | null; file_size?: number };
export class DrimeError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
type Part = string | number | null | undefined | Uint8Array;
type Req = { query?: Record<string, string | number | number[] | undefined>; json?: unknown; form?: Record<string, Part> };
const enc = new TextEncoder();
/** multipart/form-data as bytes: RN's FormData can't take a Uint8Array, its Blob can't be made from one. */
function multipart(form: Record<string, Part>) {
  const b = `drime-${shortId(11)}`, parts: Uint8Array[] = [];
  for (const [k, v] of Object.entries(form)) {
    if (v === undefined) continue;
    const file = v instanceof Uint8Array, name = String(form.relativePath ?? k).split("/").pop()!;
    const head = `--${b}\r\ncontent-disposition: form-data; name="${k}"${file ? `; filename="${encodeURIComponent(name)}"\r\ncontent-type: application/octet-stream` : ""}\r\n\r\n`;
    parts.push(enc.encode(head), file ? v : enc.encode(v === null ? "" : String(v)), enc.encode("\r\n"));
  }
  parts.push(enc.encode(`--${b}--\r\n`));
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (all.set(p, at), at + p.length), 0);
  return { body: all, type: `multipart/form-data; boundary=${b}` };
}

/** call(method, path, { query, json, form }) for one token: JSON back (or the raw Response with raw). The token goes in the header only. */
export function drime(token: string, o: { base?: string; fetch?: typeof fetch } = {}) {
  const f = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  return async function call<T = any>(method: string, path: string, x: Req & { raw?: boolean } = {}): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
    const headers: Record<string, string> = { authorization: `Bearer ${token}`, accept: "application/json" };
    let body: BodyInit | undefined;
    if (x.json !== undefined) (headers["content-type"] = "application/json"), (body = JSON.stringify(x.json));
    if (x.form) { const m = multipart(x.form); headers["content-type"] = m.type; body = m.body as Uint8Array<ArrayBuffer>; }
    const qs = Object.entries(x.query ?? {}).filter(([, v]) => v !== undefined).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join("&");
    const r = await f((o.base ?? BASE) + path + (qs ? `?${qs}` : ""), { method, headers, body });
    if (!r.ok) throw new DrimeError(r.status, `Drime said ${r.status}${await r.json().then((j: { message?: string }) => (j?.message ? `: ${j.message}` : ""), () => "")}`);
    return (x.raw ? r : await r.json()) as T;
  };
}
