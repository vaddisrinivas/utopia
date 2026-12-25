// The Mac app's chosen folder as a Store (desktop/mac/ops/Folder.swift, ADR 0170). The page names files only; the shell holds the folder.
// The shell answers a failure as "folder:<code>"; the person reads the sentence for it.
import { b64, unb64 } from "@utopia/util/bytes";
import { UserError } from "@utopia/util/say";
import type { Desktop } from "./desktop";
import type { Store } from "./folder";

const SAY: Record<string, string> = {
  none: "No folder was chosen. Choose one under Settings → Storage.",
  gone: "The folder {name} isn't there any more: it was moved, renamed or deleted. Choose it again under Settings → Storage.",
  disk: "The disk or network drive with the folder {name} isn't connected. Connect it and try again.",
  other: "A different folder is now where {name} was, so nothing was written. If it is the right one, choose it again.",
  denied: "macOS doesn't let Utopia into the folder {name}. Choose it again under Settings → Storage.",
  readonly: "The folder {name} or a file in it is read-only, so nothing could be saved.",
  full: "The disk with the folder {name} is full. Free some space, then sync again.",
  cloud: "{n} isn't downloaded from iCloud yet. Utopia asked for it: try again in a minute.",
  link: "{n} in the folder is a link or not a plain file, so Utopia leaves it alone.",
  big: "{n} is too big to open here.",
  text: "{n} in the folder is damaged: it isn't readable text.",
};
const OTHER = "The folder {name} couldn't be read or saved. Try again.";

const MIME: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", heic: "image/heic", avif: "image/avif", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", flac: "audio/flac", mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", pdf: "application/pdf", txt: "text/plain", csv: "text/csv" };

export function macStore(m: Desktop, name: string): Store {
  const call = <T>(op: string, n = "", args: object = {}) => m.call<T>(op, { ...(n && { name: n }), ...args }).catch((e: unknown) => {
    const code = /^folder:(\w+)$/.exec(e instanceof Error ? e.message : "")?.[1];
    throw new UserError(SAY[code ?? ""] ?? OTHER, { name, n });
  });
  const urls = new Map<string, string>(); // one blob URL a file: listing your photos again must not hold them twice
  const bytes = async (n: string) => {
    const d = await call<string | null>("folderRead", n, { bytes: true });
    return d == null ? null : unb64(d);
  };
  return {
    name,
    list: () => call<string[]>("folderList"),
    read: async (n) => (await call<string | null>("folderRead", n)) ?? null,
    write: async (n, text) => void (urls.delete(n), await call("folderWrite", n, { text })),
    readBytes: bytes,
    writeBytes: async (n, b) => void (urls.delete(n), await call("folderWrite", n, { data: b64(b) })),
    remove: async (n) => void (urls.delete(n), await call("folderRemove", n)),
    url: async (n) => {
      // one file that won't open (a link, still in iCloud) must not hide the others
      const b = urls.has(n) ? null : await bytes(n).catch(() => null);
      if (b) urls.set(n, URL.createObjectURL(new Blob([b as BlobPart], { type: MIME[n.split(".").pop()!.toLowerCase()] ?? "application/octet-stream" })));
      return urls.get(n) ?? "";
    },
  };
}
