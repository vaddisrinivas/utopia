// Tags and cover art through music-metadata (MIT): ID3v1/v2, FLAC/Ogg Vorbis comments, MP4 ilst, APE, RIFF INFO and more.
import { parseBuffer } from "music-metadata";

export type Picture = { mime: string; data: Uint8Array; kind?: string };
export type Tags = { format: string; tags: Record<string, string>; pictures: Picture[] };

const text = (v: unknown): string => (Array.isArray(v) ? v.map(text).filter(Boolean).join(" / ") : v && typeof v === "object" ? text((v as { text?: string }).text) : v == null ? "" : String(v));
const pair = (n?: number, of?: number) => (n ? `${n}${of ? `/${of}` : ""}` : "");
// Native ids the old reader gave standard names (so not custom): ID3 text frames, MP4 atoms, RIFF INFO chunks.
const ID3_STD = /^(TIT2|TT2|TPE1|TP1|TALB|TAL|TPE2|TP2|TRCK|TRK|TPOS|TPA|TYER|TYE|TDRC|TCON|TCO|TCOM|TCM|TBPM|TBP|TCOP|TENC|TSSE|TLEN|TPUB|TKEY|TLAN|TIT1|TIT3)$/;
const MP4_STD = /^(©nam|©ART|©alb|aART|©day|©gen|©wrt|©cmt|©too|©lyr|©grp|cprt|desc|tvsh|©pub|trkn|disk|gnre|covr)$/;
const INFO_STD = /^(INAM|IART|IPRD|ICRD|IGNR|ICMT|ITRK|ISFT|ICOP)$/;
const SKIP = /^(picture|chapters|customTags|artists|albumArtists|trackTotal|discTotal|movementTotal|year)$|Sort$/;

/** Every tag (lower-case keys: title, artist, album, albumartist, track, disc, date, genre, comment, …, custom keys too) and embedded picture. */
export async function readTags(d: Uint8Array): Promise<Tags> {
  const { format, common: c, native } = await parseBuffer(d, undefined, { duration: false }), tags: Record<string, string> = {};
  for (const [k, v] of Object.entries(c)) {
    const s = k === "trackNumber" ? pair(c.trackNumber, c.trackTotal) : k === "discNumber" ? pair(c.discNumber, c.discTotal) : SKIP.test(k) ? "" : text(v);
    if (s) tags[k === "trackNumber" ? "track" : k === "discNumber" ? "disc" : (Array.isArray(v) ? k.replace(/s$/, "") : k).toLowerCase()] = s;
  }
  if (c.artists?.length) tags.artist = c.artists.join("/");
  if (c.albumArtists?.length) tags.albumartist = c.albumArtists.join("/");
  if (!tags.date && c.year) tags.date = String(c.year);
  // Custom keys, as our reader before music-metadata kept them (whatever their value): every Vorbis comment, ID3 TXXX and
  // unnamed T-frames, MP4 "----" and unnamed atoms, RIFF INFO chunks. Keys music-metadata already named win.
  for (const { name, value } of c.customTags ?? []) if (name && text(value)) tags[name.toLowerCase()] ??= text(value);
  for (const [type, list] of Object.entries(native)) for (const { id, value } of list) {
    const v = typeof value === "string" || typeof value === "number" ? String(value) : "", id3 = type.startsWith("ID3v2");
    if (!v || (id3 && (!id.startsWith("T") || ID3_STD.test(id))) || (type === "iTunes" && MP4_STD.test(id)) || (type === "exif" && INFO_STD.test(id)) || !(id3 || type === "vorbis" || type === "iTunes" || type === "exif")) continue;
    const key = id.replace(/^(TXXX|TXX|----:[^:]*):/, "").replace(/^©/, "").toLowerCase();
    if (key) tags[key] ??= v;
  }
  return { format: format.tagTypes.join(", "), tags, pictures: (c.picture ?? []).map((p) => ({ mime: p.format, data: p.data, kind: p.type ?? "Other" })) };
}
