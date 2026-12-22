import { shortId } from "@utopia/util/id";
/** Anything as QR codes: one code when it fits, else frames "UTQ:i/n:tag:chunk" shown in a loop and collected by the scanner. */
export const qrFrames = (text: string, size = 800) => {
  if (text.length <= 1200) return [text];
  const tag = shortId(4), n = Math.ceil(text.length / size);
  return Array.from({ length: n }, (_, i) => `UTQ:${i + 1}/${n}:${tag}:${text.slice(i * size, (i + 1) * size)}`);
};

/** Feed it every scanned code; it answers with progress, and the whole text once every frame is in. */
export const qrCollector = () => {
  const got = new Map<number, string>();
  let tag = "";
  return (s: string): { done?: string; have: number; of: number } => {
    const m = /^UTQ:(\d+)\/(\d+):(\w+):([\s\S]*)$/.exec(s);
    if (!m) return { done: s, have: 1, of: 1 };
    if (m[3] !== tag) (got.clear(), (tag = m[3]));
    got.set(+m[1], m[4]);
    const n = +m[2];
    return got.size < n ? { have: got.size, of: n } : { done: Array.from({ length: n }, (_, i) => got.get(i + 1)).join(""), have: n, of: n };
  };
};
