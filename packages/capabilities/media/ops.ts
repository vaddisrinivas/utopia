// media.trim / media.render (ADR 0084). Argument shapes mirror contracts action.native-args; the pure part (checks, WAV trim) lives here,
// the codec for mp4/m4a/webm is a platform engine passed in by the native arm (no codec library is bundled).
import { z } from "zod";

export const TrimArgs = z.object({ src: z.string(), from: z.number().min(0), to: z.number().min(0), into: z.string().optional() })
  .refine((a) => a.to > a.from, { message: "trim: `to` must be after `from`" });
const RenderArgs = z.object({
  src: z.string(), to: z.enum(["mp4", "m4a", "wav", "webm"]),
  width: z.number().int().min(1).optional(), height: z.number().int().min(1).optional(), kbps: z.number().int().min(1).optional(), into: z.string().optional(),
});
export type TrimArgs = z.infer<typeof TrimArgs>;
type RenderArgs = z.infer<typeof RenderArgs>;
export type MediaResult = { uri: string } | { error: "unsupported"; op: string } | { error: "invalid"; message: string };
/** What a platform supplies: bytes/URI in, URI out. Absent on web → typed `unsupported`. */
export type MediaEngine = { trim?: (a: TrimArgs) => Promise<string>; render?: (a: RenderArgs) => Promise<string> };

/** Cut a 16-bit/any-PCM RIFF WAV to [from, to) seconds; clamps to the clip. Throws on a non-PCM or malformed file. */
export function trimWav(wav: Uint8Array, from: number, to: number): Uint8Array {
  const v = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const tag = (o: number) => String.fromCharCode(...wav.subarray(o, o + 4));
  if (wav.length < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("not a WAV file");
  let fmt = -1, data = -1, dataLen = 0;
  for (let o = 12; o + 8 <= wav.length;) {
    const len = v.getUint32(o + 4, true);
    if (tag(o) === "fmt ") fmt = o + 8;
    if (tag(o) === "data") { data = o + 8; dataLen = Math.min(len, wav.length - data); break; }
    o += 8 + len + (len & 1);
  }
  if (fmt < 0 || data < 0) throw new Error("WAV has no fmt/data chunk");
  if (v.getUint16(fmt, true) !== 1) throw new Error("only PCM WAV can be trimmed here");
  const rate = v.getUint32(fmt + 4, true), frame = v.getUint16(fmt + 12, true);
  const frames = Math.floor(dataLen / frame);
  const a = Math.min(frames, Math.floor(from * rate)), b = Math.min(frames, Math.max(a, Math.floor(to * rate)));
  const body = wav.subarray(data + a * frame, data + b * frame);
  const out = new Uint8Array(44 + body.length), o = new DataView(out.buffer);
  out.set(wav.subarray(0, 12)); out.set(wav.subarray(fmt - 8, fmt + 16), 12); // RIFF/WAVE header + 16-byte fmt chunk
  out.set(new TextEncoder().encode("data"), 36);
  o.setUint32(16, 16, true); o.setUint32(4, 36 + body.length, true); o.setUint32(40, body.length, true); out.set(body, 44);
  return out;
}

const run = async (op: "trim" | "render", schema: z.ZodTypeAny, args: unknown, fn?: (a: never) => Promise<string>): Promise<MediaResult> => {
  const p = schema.safeParse(args);
  if (!p.success) return { error: "invalid", message: p.error.issues[0]?.message ?? "bad arguments" };
  if (!fn) return { error: "unsupported", op: `media.${op}` };
  return { uri: await fn(p.data as never) };
};
export const mediaTrim = (args: unknown, e: MediaEngine) => run("trim", TrimArgs, args, e.trim as never);
export const mediaRender = (args: unknown, e: MediaEngine) => run("render", RenderArgs, args, e.render as never);
