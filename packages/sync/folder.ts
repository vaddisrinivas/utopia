// Your library as a folder: every app and its data is a plain JSON file, merged both ways with whatever the folder holds.
// The folder can be anything that syncs: Google Drive, OneDrive, Dropbox or iCloud (via the system picker), a folder
// rclone/Syncthing keeps in sync, or a WebDAV address (`rclone serve webdav gdrive:Utopia`, Nextcloud, Koofr…).
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import type { JsonObject } from "../../src/a2ui";
import type { Lock } from "../device/applock";
import { b64 } from "../blocks/base64";
import { callConnector, type Connector, type Cred } from "../runtime/connector";
import type { UtopiaPackage } from "../runtime/package";
import type { MergeableStore } from "tinybase";
import * as crdt from "./crdt";
import type { Vault } from "./sync";
import { netFetch } from "../net/fetch";
const fetch = netFetch("folder");

/** signers are publisher pins (app id → key); folders group apps on the home screen; locks carry locked apps' keys wrapped by the sync key (applock.ts), their data sealed; older snapshots lack them. */
export type Snapshot = {
  order: string[]; apps: Record<string, UtopiaPackage>; data: Record<string, JsonObject>; grants: Record<string, boolean>;
  signers?: Record<string, string>; folders?: HomeFolder[]; locks?: Record<string, Lock>;
  /** Push from outside (N7): each device's Expo push token → its platform and when it last registered, so the always-on runner can reach a closed phone. Merges like any field; stale ones are pruned on read. */
  push?: Record<string, { platform: string; at: number }>;
  revoked?: Record<string, number>; // ADR 0047: withdrawn capability tokens (nonce: when the token would have ended); only grows
  /** Your secrets and connector settings, each sealed with your sync code's key (vault.ts). */
  vault?: Vault;
  /** Settings that follow you to every device: the language and digit style (device.ts PREFS). A key left out means "match the device". Absent in a snapshot from an older Utopia: keep yours. */
  prefs?: Record<string, string>;
  /** Workspace records (ADR 0062, ADR 0069): people, groups and devices, so every device checks the same rules. Absent in a snapshot from an older Utopia: keep yours. */
  workspaces?: Record<string, { id: string; owner: string; groups: Record<string, string[]>; people: Record<string, string[]>; devices: Record<string, { person: string; only?: string[] }>; used?: string[] }>;
};
/** A folder of apps on the home screen. Its name is your text: synced as data, never part of a file name. */
export type HomeFolder = { id: string; name: string; apps: string[] };
/** Folders as they arrive (another device, a backup, a hand-edited index): well-formed, ids once, each app in one folder at most (the first). */
export const homeFolders = (x: unknown): HomeFolder[] => {
  const ids = new Set<string>(), seen = new Set<string>();
  return (Array.isArray(x) ? x : []).flatMap((f: Partial<HomeFolder> | null) => {
    if (!f || typeof f !== "object" || typeof f.id !== "string" || !f.id || ids.has(f.id)) return [];
    ids.add(f.id);
    const apps = (Array.isArray(f.apps) ? f.apps : []).filter((a): a is string => typeof a === "string" && !seen.has(a) && !!seen.add(a));
    return [{ id: f.id, name: (typeof f.name === "string" && Array.from(f.name.trim()).slice(0, 40).join("")) || "Folder", apps }];
  });
};
/** A folder, wherever it lives: text for the library's JSON, bytes for media files. */
export type Store = {
  name: string; list(): Promise<string[]>; read(n: string): Promise<string | null>; write(n: string, t: string): Promise<void>;
  readBytes(n: string): Promise<Uint8Array | null>; writeBytes(n: string, b: Uint8Array, mime: string): Promise<void>; remove(n: string): Promise<void>; url(n: string): Promise<string>;
};

const APP = ".utopia.json", DATA = ".data.json", INDEX = "utopia.json";
const ids = (names: string[], ext: string) => names.filter((n) => n.endsWith(ext)).map((n) => n.slice(0, -ext.length)).filter((id) => /^[a-z0-9][a-z0-9-]*$/.test(id)); // skips "x (1)" conflict copies
/** A short hash of a file's JSON (not its bytes), so spacing doesn't count and the last-sync copy can be checked too. */
const hash = (json: string) => sum(utf8ToBytes(json));
type Sums = Record<string, string>;
/** The folder as read: the snapshot, the hashes its index vouches for, and the hashes of what was there. */
type Seen = { snap: Snapshot; sums?: Sums; got: Sums };

/**
 * Reads the folder; throws if a file is unreadable or isn't the one the index holds a hash for (still uploading),
 * so a half-synced folder never looks like deletions or passes off old data as new. Indexes without hashes load as before.
 */
async function load(s: Store, base: unknown): Promise<Seen | null> {
  const names = await s.list();
  if (!names.includes(INDEX)) return null;
  const text = async (n: string) => {
    const t = await s.read(n);
    if (t === null) throw new Error(`${n} is still uploading. Try again in a minute.`);
    return t;
  };
  const index = JSON.parse(await text(INDEX)), sums: Sums | undefined = index?.sums, got: Sums = {}, last = (base ?? {}) as Partial<Snapshot>;
  const get = async (n: string, old: unknown) => {
    const t = await text(n), v = JSON.parse(t), want = sums?.[n];
    got[n] = hash(JSON.stringify(v));
    // a mismatch is an upload on its way, unless an older Utopia wrote the file (no final newline: it doesn't keep hashes)
    // or the index still holds what this device saw last time (the file changed after: by hand, or a round cut short before the index)
    if (want && got[n] !== want && t.endsWith("\n") && (old === undefined || hash(JSON.stringify(old)) !== want)) throw new Error(`${n} is still uploading. Try again in a minute.`);
    return v;
  };
  const all = async (ext: string, old: Record<string, unknown> = {}) => Object.fromEntries(await Promise.all(ids(names, ext).map(async (id) => [id, await get(id + ext, old[id])] as const)));
  const snap = { order: index?.order ?? [], grants: index?.grants ?? {}, signers: index?.signers, locks: index?.locks, folders: index?.folders, ...(index?.vault && { vault: index.vault }), apps: await all(APP, last.apps), data: await all(DATA, last.data) };
  return { snap, sums, got };
}

/**
 * Writes only files that changed, so cloud sync clients upload as little as possible, and reads each back. The index,
 * with a hash per file, goes last, so it never vouches for a file that didn't land. No temp file and rename: on phones
 * (expo-file-system) and WebDAV, moving over a file deletes it first, and a missing file looks like a deletion.
 */
async function save(s: Store, next: Snapshot, prev: Seen | null, wire: unknown, was: unknown) {
  const put = async (n: string, v: unknown, old: unknown, had?: string) => {
    const json = JSON.stringify(v);
    if (json === JSON.stringify(old)) return had ?? hash(json);
    const t = JSON.stringify(v, null, 1) + "\n"; // the newline tells a file from one an older Utopia wrote
    await s.write(n, t);
    if ((await s.read(n)) !== t) throw new Error(`Couldn't save ${n} to the folder`);
    return hash(json);
  };
  const sums: Sums = {};
  for (const [id, p] of Object.entries(next.apps)) sums[id + APP] = await put(id + APP, p, prev?.snap.apps[id], prev?.got[id + APP]);
  for (const [id, d] of Object.entries(next.data)) sums[id + DATA] = await put(id + DATA, d, prev?.snap.data[id], prev?.got[id + DATA]);
  for (const id of Object.keys(prev?.snap.apps ?? {})) if (!next.apps[id]) await Promise.all([s.remove(id + APP), s.remove(id + DATA)]);
  const head = (s: Snapshot, sums?: Sums) => ({ app: "Utopia", order: s.order, folders: s.folders, grants: s.grants, signers: s.signers, locks: s.locks, vault: s.vault, sums }); // vault: your secrets, each sealed with your code (vault.ts)
  sums[CRDT] = await put(CRDT, wire, was, prev?.got[CRDT]);
  await put(INDEX, head(next, Object.fromEntries(Object.entries(sums).sort(([x], [y]) => (x < y ? -1 : 1)))), prev && head(prev.snap, prev.sums)); // sorted: same bytes on every device
}

const CRDT = "utopia.crdt.json"; // the merge's truth: the CRDT content (crdt.ts). The files above are its readable copy, and how an older Utopia's folder is first read.
/**
 * One round on `store` (this device's edits are in): the folder's content is merged in (a folder an older Utopia wrote is filled in from its files, never
 * overwriting), then the folder gets the result: the readable files, only those that changed, and the content. A locked app's file holds only its sealed data.
 */
export async function syncFolder(s: Store, store: MergeableStore, base: unknown) {
  const theirs = await load(s, base), had = await s.read(CRDT);
  let content: unknown;
  try { content = had && JSON.parse(had); } catch { throw new Error(`${CRDT} is still uploading. Try again in a minute.`); }
  crdt.take(store, content || theirs?.snap || {});
  if (content && theirs && [undefined, hash(JSON.stringify(content))].includes(theirs.sums?.[CRDT])) { // the index doesn't know this content (an older Utopia wrote the files after it) or vouches for exactly it: what the files differ by (that Utopia, a hand edit) is taken in, as an edit now
    const was = crdt.load();
    crdt.take(was, content);
    crdt.edit(store, filed(crdt.snapshot(was) as Snapshot), filed(theirs.snap));
  }
  await save(s, crdt.snapshot(store) as Snapshot, theirs, crdt.wire(store), content);
}
const filed = ({ order, grants, signers, locks, folders, vault, apps, data }: Snapshot) => ({ order, grants, signers, locks, folders, vault, apps, data }); // what the files carry

// Media an app keeps (a sound, a recording, a phone's photo) is a plain file in the folder, f-<app>-<hash>.<ext>: named by
// its bytes (sha256), so two devices adding the same file agree on one name. The app id is safe; no user text is ever in a name.
const NAME = "f-[a-z0-9][a-z0-9-]*-[0-9a-f]{16}\\.[a-z0-9]{1,5}", EXT = /^(?:mp3|m4a|aac|wav|ogg|opus|flac|webm|mp4|m4v|mov|jpe?g|png|gif|webp|heic|avif|pdf|txt|csv|zip|glb|gltf)$/;
export const sum = (b: Uint8Array) => bytesToHex(sha256(b)).slice(0, 16);
/** `hash`: the hex sha256 of the bytes (a phone's own digest of the file gives the same as `sum`). */
export const fileName = (app: string, hash: string, ext: string) =>
  `f-${/^[a-z0-9][a-z0-9-]*$/.test(app) ? app : "utopia"}-${hash.slice(0, 16).toLowerCase()}.${EXT.test((ext = ext.toLowerCase())) ? ext : "bin"}`;
/** The media file a reference names: "media:<name>", or a phone's copy ("file:///…/<name>", maybe another phone's). */
export const fileOf = (uri: string) => new RegExp(`^(?:media:|file:.*/)(${NAME})$`).exec(uri)?.[1];
/** Every media file a value names, wherever it sits (a Markdown image too). */
export const filesIn = (v: unknown) => new Set([...JSON.stringify(v ?? null).matchAll(new RegExp(`(?:media:|/)(${NAME})(?![a-z0-9])`, "g"))].map((m) => m[1]));
/** A media file from the folder, or null while it isn't all there: its bytes must give its name. */
export const readFile = async (s: Store, n: string) => {
  const b = await s.readBytes(n);
  return b && n.includes(`-${sum(b)}.`) ? b : null;
};
/**
 * Uploads the named media files this device holds and the folder lacks; before the data naming them, so no device finds
 * a name without its file. One that won't go up is tried again next round rather than holding back the data. Returns those.
 */
export async function putFiles(s: Store, names: Set<string>, get: (n: string) => Promise<{ bytes: Uint8Array; mime: string } | null>) {
  if (!names.size) return [];
  const there = new Set(await s.list()), stuck: string[] = [];
  for (const n of names) {
    const f = there.has(n) ? null : await get(n).catch(() => null);
    if (f) await s.writeBytes(n, f.bytes, f.mime || "application/octet-stream").catch(() => stuck.push(n));
  }
  return stuck;
}

/** Your own files in the folder (photos, videos, music, docs) for apps that ask (perm files). Apps' media files, plain or sealed, are their data: not listed. */
export async function folderFiles(s: Store) {
  const names = (await s.list()).filter((n) => !n.endsWith(".json") && !n.startsWith(".") && !fileOf(`media:${n}`) && !/^u-[0-9a-f]{32}\.bin$/.test(n)); // sealed media (blobs.ts) too
  return Promise.all(names.slice(0, 300).map(async (name) => ({ id: name, name, url: await s.url(name) })));
}

/** A WebDAV folder: rclone (`rclone serve webdav remote:Utopia --addr :8080`), Nextcloud, Koofr, pCloud and others. */
export const davStore = (base: string, user = "", pass = ""): Store => {
  const root = base.replace(/\/?$/, "/"), auth: Record<string, string> = user ? { authorization: `Basic ${btoa(`${user}:${pass}`)}` } : {};
  const req = async (n: string, init: RequestInit = {}) => fetch(root + encodeURIComponent(n), { ...init, headers: { ...auth, ...(init.headers as object) } });
  const put = async (n: string, body: BodyInit, type: string) => {
    const r = await req(n, { method: "PUT", body, headers: { "content-type": type } });
    if (!r.ok) throw new Error(`The folder said ${r.status}`);
  };
  return {
    name: new URL(root).host,
    list: async () => {
      const r = await fetch(root, { method: "PROPFIND", headers: { ...auth, depth: "1" } });
      if (!r.ok) throw new Error(`The folder said ${r.status}`);
      return [...(await r.text()).matchAll(/<(?:\w+:)?href>([^<]+)<\//gi)].map((m) => decodeURIComponent(m[1].replace(/\/$/, "").split("/").pop() ?? "")).filter((n) => n && !root.endsWith(`/${n}/`));
    },
    read: async (n) => {
      const r = await req(n);
      return r.ok ? r.text() : null;
    },
    write: (n, t) => put(n, t, "application/json"),
    readBytes: async (n) => {
      const r = await req(n);
      return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
    },
    writeBytes: (n, b, mime) => put(n, b as Uint8Array<ArrayBuffer>, mime),
    remove: async (n) => void (await req(n, { method: "DELETE" })),
    url: async (n) => root + encodeURIComponent(n),
  };
};

/**
 * Any HTTP storage from a connector's ops: `list` (names, or objects with a `name` via `map`; XML from S3 or WebDAV is read as it is),
 * `get` (`{name}` → the file's bytes), `put` (`{name, data, mime}` with `body: "{data}"`), `delete` (`{name}`), and an optional `url`.
 * So S3 (`sign: sigv4`), Backblaze, MinIO, WebDAV (`PROPFIND`) or your own server are configuration, not code. A missing file (404) reads as null.
 */
export const connectorStore = (c: Connector, cred: Cred, f?: typeof fetch): Store => {
  const cc: Connector = { ...c, ops: { ...c.ops, ...(c.ops.get && { get: { ...c.ops.get, as: "bytes" as const } }) } }; // a file is bytes, never parsed
  const call = (op: string, args: Record<string, unknown> = {}) => callConnector(cc, op, args, cred, f);
  const missing = (e: unknown) => ((e as { status?: number }).status === 404 ? null : Promise.reject(e));
  const bytes = (n: string) => call("get", { name: n }).then((r) => (r instanceof Uint8Array ? r : r == null ? null : utf8ToBytes(typeof r === "string" ? r : JSON.stringify(r))), missing);
  const put = (name: string, data: Uint8Array, mime: string) => call("put", { name, data, mime }).then(() => undefined);
  return {
    name: c.name,
    list: async () => {
      const r = await call("list"), safe = (x: string) => { try { return decodeURIComponent(x); } catch { return x; } };
      const names = typeof r === "string" ? [...r.matchAll(/<(?:\w+:)?(?:Key|href)>([^<]+)</gi)].map((m) => m[1]).filter((x) => !x.endsWith("/")).map((x) => safe(x.split("/").pop() ?? "")) : Array.isArray(r) ? r.map((x) => (typeof x === "string" ? x : String((x as { name?: unknown } | null)?.name ?? ""))) : [];
      return names.filter(Boolean);
    },
    read: async (n) => ((b) => (b ? new TextDecoder().decode(b) : null))(await bytes(n)),
    write: (n, t) => put(n, utf8ToBytes(t), "application/json"),
    readBytes: bytes,
    writeBytes: put,
    remove: async (n) => void (await call("delete", { name: n }).catch(missing)),
    url: async (n) => (c.ops.url ? String(await call("url", { name: n })) : `data:application/octet-stream;base64,${b64((await bytes(n)) ?? new Uint8Array())}`),
  };
};

/** What the `dav` secret holds: a WebDAV address, or (with `connector`) any storage a connector describes: `user` and `pass` are the account's user and token. */
export type DavSecret = { url: string; user?: string; pass?: string; connector?: Connector };
export const openDav = (d: DavSecret): Store => (d.connector ? connectorStore(d.connector, { user: d.user, token: d.pass }) : davStore(d.url, d.user, d.pass));
