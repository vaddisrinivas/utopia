import { isBytes, type Bytes, type Out, type Tool } from "./kit";

/** How files get in and out on this platform (device.ts gives the real one; tests give a fake). */
export type FileIO = { read(uri: string): Promise<Uint8Array>; write(f: Bytes): Promise<string> };
export type Shown = { text: string; files: { name: string; mime: string; size: number; uri: string }[]; ok: boolean };

const one = (v: unknown) => (Array.isArray(v) && v.length <= 1 && !v.some((x) => x && typeof x === "object" && "uri" in x) ? v[0] : v); // ChoicePicker stores [choice]
const picked = (v: unknown): v is { uri: string; name?: string; mimeType?: string } => !!v && typeof v === "object" && typeof (v as { uri?: unknown }).uri === "string";

/** Turns form values into a tool's inputs (picked files become bytes), runs it, and turns the result into something an app can show. */
export async function runTool(t: Tool, form: Record<string, unknown>, io: FileIO): Promise<Shown> {
  const input: Record<string, unknown> = {};
  for (const f of t.in) {
    let v = one(form?.[f.name] ?? f.value);
    if (f.kind === "file" || f.kind === "files") {
      const list = (Array.isArray(v) ? v : v ? [v] : []).filter(picked);
      if (!list.length && f.optional) continue;
      if (!list.length) throw new Error(`Choose ${f.label ?? f.name} first`);
      const files = await Promise.all(list.map(async (p) => ({ name: p.name ?? "file", mime: p.mimeType ?? "", data: await io.read(p.uri) })));
      v = f.kind === "file" ? files[0] : files;
    } else if (f.kind === "number") v = v === "" || v === undefined ? undefined : Number(v);
    else if (f.kind === "bool") v = v === true || v === "true";
    input[f.name] = v;
  }
  return show(await t.run(input), io);
}

export async function show(out: Out, io: FileIO): Promise<Shown> {
  const files = isBytes(out) ? [out] : Array.isArray(out) && out.length && out.every(isBytes) ? (out as Bytes[]) : [];
  if (files.length) return { ok: true, text: files.map((f) => `${f.name} · ${size(f.data.length)}`).join("\n"), files: await Promise.all(files.map(async (f) => ({ name: f.name, mime: f.mime, size: f.data.length, uri: await io.write(f) }))) };
  return { ok: true, files: [], text: typeof out === "string" ? out : typeof out === "object" ? JSON.stringify(out, null, 2) : String(out) };
}

export const size = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
