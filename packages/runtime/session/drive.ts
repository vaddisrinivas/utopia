import { shortId } from "@utopia/util/id";
import { shaHex } from "@utopia/util/hash";
// Google Drive as your folder: one folder named Utopia, through Drive's own API with plain fetch.
// Scope drive.file only: Utopia sees the files it made and nothing else in your Drive. A public client: no secret anywhere.
// Also the one Google token (one sign-in, docs/guide/storage.md) that Drive, your Google account's sync and any later Google feature share (googleAccess).
import Constants from "expo-constants";
import { Platform } from "react-native";
import type { Store } from "@utopia/drime/store";
import { Retryable, type Io } from "@utopia/runtime/session/sync";
import { secret, setSecret } from "@utopia/net/secrets";
import { netFetch } from "@utopia/net/fetch";
import { tryParse } from "@utopia/util/json";
const fetch = netFetch("drive");

const API = "https://www.googleapis.com/drive/v3/files", UPLOAD = "https://www.googleapis.com/upload/drive/v3/files", DIR = "application/vnd.google-apps.folder";
export const SCOPE = "https://www.googleapis.com/auth/drive.file";
/** Drive's hidden app folder: your Google account's sync lives there, out of sight in your Drive. Non-sensitive, like drive.file. */
export const APPDATA = "https://www.googleapis.com/auth/drive.appdata";

/** The one access token and every scope it carries: a secret, memory only, never storage, a snapshot, the log or the folder. Gone on reload. */
type Held = { token: string; until: number; scopes: string[] };
let now: Held | null = null;
const fresh = (scopes: string[]) => (now && now.until - Date.now() > 300_000 && scopes.every((s) => now!.scopes.includes(s)) ? now.token : null);

/**
 * The Utopia folder in Drive as a Store. drive.file only sees what this app made, so the folder is looked up by name,
 * oldest first (two devices that each made one agree on the same). `memo` keeps its id between rounds; a name → id map
 * from the listing makes a second write an update, never a duplicate.
 */
export const driveStore = (token: string, memo: { folder?: string } = {}): Store => {
  const call = async (url: string, init: RequestInit = {}) => {
    const r = await fetch(url, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers as Record<string, string>) } });
    if (r.status === 401 && now?.token === token) now = null; // expired or taken back: the next round asks for a new one
    if (!r.ok) throw Object.assign(new Error(`Google Drive said ${r.status}`), { status: r.status });
    return r;
  };
  const query = (q: string, page = "") => `${API}?q=${encodeURIComponent(q)}&fields=nextPageToken,files(id,name)&orderBy=createdTime&pageSize=1000&spaces=${memo.folder === "appDataFolder" ? "appDataFolder" : "drive"}${page && `&pageToken=${encodeURIComponent(page)}`}`;
  let dir: Promise<string> | undefined, ids: Map<string, string[]> | undefined; // same-named copies: the oldest counts, as on every device
  const folder = () => (dir ??= (async () => {
    if (memo.folder) return memo.folder;
    const found: string | undefined = (await (await call(query(`name = 'Utopia' and mimeType = '${DIR}' and trashed = false`))).json()).files?.[0]?.id;
    return (memo.folder = found ?? (await (await call(`${API}?fields=id`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Utopia", mimeType: DIR }) })).json()).id as string);
  })().catch((e) => ((dir = undefined), Promise.reject(e))));
  const scan = async () => {
    const id = await folder(), map = new Map<string, string[]>();
    let page = "";
    do {
      const r = await (await call(query(`'${id}' in parents and mimeType != '${DIR}' and trashed = false`, page))).json();
      for (const f of r.files ?? []) map.set(f.name, [...(map.get(f.name) ?? []), f.id]);
      page = r.nextPageToken ?? "";
    } while (page);
    return (ids = map);
  };
  const idOf = async (n: string) => (ids ?? (await scan())).get(n)?.[0];
  const get = async <T,>(n: string, as: (r: Response) => Promise<T>) => {
    const id = await idOf(n);
    return id ? call(`${API}/${id}?alt=media`).then(as, (e) => (e.status === 404 ? null : Promise.reject(e))) : null;
  };
  const put = async (n: string, data: string | Uint8Array, type: string) => {
    const id = await idOf(n), b = `utopia-${shortId(11)}`;
    const meta = id ? {} : { name: n, parents: [await folder()] };
    const head = `--${b}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\ncontent-type: ${type}\r\n\r\n`, tail = `\r\n--${b}--`;
    const body = typeof data === "string" ? head + data + tail : new Blob([head, data as Uint8Array<ArrayBuffer>, tail]); // a media file's bytes go up as they are
    const r = await call(`${id ? `${UPLOAD}/${id}` : UPLOAD}?uploadType=multipart&fields=id`, { method: id ? "PATCH" : "POST", headers: { "content-type": `multipart/related; boundary=${b}` }, body });
    if (!id) ids?.set(n, [(await r.json()).id]);
  };
  return {
    name: "Google Drive",
    list: async () => [...(await scan()).keys()],
    read: (n) => get(n, (r) => r.text()),
    write: (n, t) => put(n, t, "application/json"),
    readBytes: (n) => get(n, async (r) => new Uint8Array(await r.arrayBuffer())),
    writeBytes: (n, b, mime) => put(n, b, mime),
    // to Drive's trash, not gone: a removed app can still be fished out for 30 days. The hidden app folder has no trash (Google refuses it there), so there it is deleted
    remove: async (n) => {
      for (const id of (ids ?? (await scan())).get(n) ?? []) await call(`${API}/${id}`, memo.folder === "appDataFolder" ? { method: "DELETE" } : { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ trashed: true }) });
      ids?.delete(n);
    },
    // a blob URL: a link with the token in it could end up in an app's data and sync
    url: async (n) => {
      const id = await idOf(n);
      return id ? URL.createObjectURL(await (await call(`${API}/${id}?alt=media`)).blob()) : "";
    },
  };
};

type Token = { access_token: string; expires_in: number; scope?: string; error?: string };
type Gis = { accounts: { oauth2: { initTokenClient(c: object): { requestAccessToken(): void }; hasGrantedAllScopes(r: Token, ...s: string[]): boolean } } };
const memo: { folder?: string } = {};
let gis: Promise<Gis> | undefined, quiet = false;

/** Google's sign-in script, loaded only once Drive is used (scripts/pwa.mjs lets exactly this URL through). */
const load = () => (gis ??= new Promise<Gis>((ok, no) => {
  const s = document.createElement("script");
  s.src = "https://accounts.google.com/gsi/client";
  s.onload = () => ok((globalThis as unknown as { google: Gis }).google);
  s.onerror = () => ((gis = undefined), s.remove(), no(new Error("Couldn't reach Google sign-in")));
  document.head.appendChild(s);
}));

/** Web: Google's script. include_granted_scopes (its default) makes each token carry every scope given before, so one serves all. */
const gisToken = (client: string, prompt: "" | "none", scopes: string[], what: string) => load().then((g) => new Promise<Held>((ok, no) => {
  if (prompt === "none") setTimeout(() => no(new Error("Google didn't answer")), 30_000);
  g.accounts.oauth2.initTokenClient({
    client_id: client, scope: scopes.join(" "), prompt,
    callback: (r: Token) => {
      if (r.error || !g.accounts.oauth2.hasGrantedAllScopes(r, ...scopes)) return no(new Error(`${what} access wasn't given`));
      ok({ token: r.access_token, until: Date.now() + r.expires_in * 1000, scopes: r.scope?.split(" ") ?? scopes });
    },
    error_callback: (e: { type?: string }) => no(new Error(e.type === "popup_failed_to_open" ? "The browser blocked Google's sign-in window. Tap again." : "Google sign-in was closed")),
  }).requestAccessToken();
}));

/**
 * A new token for `scopes` plus those already held. prompt "" may open Google's window (consent only for what's new); "none"
 * shows nothing and fails instead. Phones: the system browser and a refresh token (googleNative.ts).
 */
const token = async (client: string, prompt: "" | "none", scopes = [SCOPE], what = "Google Drive") => {
  const want = [...new Set([...(now?.scopes.filter((s) => s.startsWith("https://")) ?? []), ...scopes])];
  const native = Platform.OS !== "web" && (await import("./googleNative")).nativeToken;
  const mine = myGoogleClient();
  now = native ? await native(mine?.client_id === client ? mine : { client_id: client }, prompt === "", want, what) : await gisToken(client, prompt, want, what);
  return now.token;
};

/**
 * Your Google OAuth client (docs/design/everywhere.md): the JSON Google Cloud gives you, pasted or picked in Settings, kept as the
 * `google` secret so it reaches your other devices too. Ahead of app.json's googleClientId. Google's script on the web takes a
 * "web" client (with this site's address as an authorised JavaScript origin).
 */
export type GoogleClient = { client_id: string; client_secret?: string; type: "web" | "installed" };
export function parseGoogleClient(text: string, phone = Platform.OS !== "web"): GoogleClient {
  const id = text.trim();
  if (/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) return { client_id: id, type: phone ? "installed" : "web" }; // iOS and Android clients have no JSON: their id alone
  let j: Record<string, { client_id?: unknown; client_secret?: unknown }>;
  try { j = JSON.parse(id); } catch { throw new Error("That isn't Google's client JSON or id: get it from Google Cloud › APIs & Services › Credentials"); }
  const type = j?.web ? "web" : j?.installed ? "installed" : null, c = type ? j[type] : (j as { client_id?: unknown; client_secret?: unknown });
  if (typeof c?.client_id !== "string" || !/\.apps\.googleusercontent\.com$/.test(c.client_id)) throw new Error("No Google client id in it (…apps.googleusercontent.com)");
  return { client_id: c.client_id, ...(typeof c.client_secret === "string" && { client_secret: c.client_secret }), type: type ?? "web" };
}
/**
 * One client per kind, both in the `google` secret: a "web" one for browsers and the Mac app (its JavaScript origin this site),
 * an "installed" one for phones (an iOS client with the app id as bundle id; Android takes the same id back through the app's
 * URL scheme). Older single-client secrets read as their own kind.
 */
type Clients = Partial<Record<GoogleClient["type"], GoogleClient>>;
const clients = (): Clients => { try { const j = JSON.parse(secret("google")); return j?.client_id ? { [j.type ?? "web"]: j } : j ?? {}; } catch { return {}; } };
const kind = (): GoogleClient["type"] => (Platform.OS === "web" ? "web" : "installed");
/** Keep `c` under its kind; null forgets this platform's kind. */
export const setGoogleClient = (c: GoogleClient | null) => {
  const all = { ...clients(), ...(c && { [c.type]: c }) };
  if (!c) delete all[kind()];
  setSecret("google", Object.keys(all).length ? JSON.stringify(all) : "");
};
/** Your client for this platform. */
export const myGoogleClient = (): GoogleClient | null => clients()[kind()] ?? null;
/** The client id to sign in with on this platform: yours, else app.json's. */
export const googleClientId = (): string => myGoogleClient()?.client_id || ((Constants.expoConfig?.extra?.googleClientId as Record<string, string> | undefined)?.[Platform.OS] ?? "");

/** Drive is on: utopia:drive holds the client id (public, not a secret) it signed in with, so renewals need no app.json. */
const client = () => globalThis.localStorage.getItem("utopia:drive") ?? "";
export const driveOn = () => !!client();
export const forgetDrive = () => ((quiet = false), delete memo.folder, globalThis.localStorage.removeItem("utopia:drive"));

/** Settings' Connect (a tap, so Google's window may open). Drive becomes the folder; its first round has no base, so nothing reads as deleted. */
export async function connectDrive(clientId: string) {
  const was = now;
  now = null;
  await token(clientId, "").catch((e) => { now = was; throw e; }); // the window was closed: Drive stays as it was
  forgetDrive(); // maybe another Google account: find its own folder
  const ls = globalThis.localStorage;
  ls.setItem("utopia:drive", clientId);
  ls.setItem("utopia:folderName", "Google Drive");
  ["dav", "folderBase"].forEach((k) => ls.removeItem(`utopia:${k}`));
  return "Google Drive";
}

/**
 * Drive for one sync round. The token lasts an hour: background rounds renew it without a window (once: a browser that
 * blocks that is left alone until a tap); a tap (`ask`) falls back to Google's window.
 */
export async function openDrive(ask = false): Promise<Store | null> {
  const t = await quietly(client(), [SCOPE], ask);
  return t ? driveStore(t, memo) : null;
}
/** A token for a sync round: a background round tries once without a window, then waits for a tap (`ask`). */
const quietly = async (c: string, scopes: string[], ask: boolean) => {
  let t = fresh(scopes);
  if (!t && (ask || !quiet)) t = ask ? await token(c, "", scopes) : await token(c, "none", scopes).catch(() => ((quiet = true), null));
  if (t) quiet = false;
  return t;
};

/** A Google token for more scopes (a later Google feature, an MCP server wanting one): the shared one when it carries them, renewed without a window while it can, Google's window on a tap (`ask`). */
export async function googleAccess(client: string, scopes: string[], what: string, ask = false) {
  return fresh(scopes) ?? (ask ? token(client, "", scopes, what) : token(client, "none", scopes, what).catch(() => Promise.reject(new Error(`Connect ${what} again in Settings → Connections`))));
}
/** A connector disconnected: the next call asks Google again rather than reuse a token carrying its scopes. */
export const forgetGoogle = (scopes: string[]) => void (scopes.every((s) => now?.scopes.includes(s)) && (now = null));

// --- Your Google account as the sync mailbox: the sealed snapshot as one file in Drive's hidden app folder ---
/** Signed in to your Google account for sync: utopia:google holds the client id (public) it signed in with. */
const account = () => globalThis.localStorage.getItem("utopia:google") ?? "";
export const googleOn = () => !!account();
/** Settings' Sign in with Google (a tap): drive.appdata and drive.file in one consent. */
export async function signInGoogle(clientId: string) {
  now = null; // maybe another account
  await token(clientId, "", [APPDATA, SCOPE], "Google");
  globalThis.localStorage.setItem("utopia:google", clientId);
}
export async function signOutGoogle() {
  now = null;
  globalThis.localStorage.removeItem("utopia:google");
  if (Platform.OS !== "web") setSecret("googleRefresh", "");
}
/** Drive's hidden app folder as a Store (null without a token yet: background rounds wait for a tap). */
export async function appData(ask = false): Promise<Store | null> {
  const t = account() && (await quietly(account(), [APPDATA], ask)); // not signed in here (a QR pair got here first): wait for Sign in
  return t ? driveStore(t, { folder: "appDataFolder" }) : null;
}

/**
 * A space's sealed snapshot as one file { rev, h, blob } in a Store (Drive's app folder): an Io for syncOnce. Drive has no
 * compare-and-swap, so like nostr.ts a write is checked first (a newer revision: pull again) and read back after; one
 * overtaken later by another device's write at the same revision reads as a fork (merged with no base).
 */
export function storeIo(s: Store, name = "utopia-sync.json", wait = 1000): Io {
  type File = { rev: number; h: string; blob: string };
  const MINE = `utopia:storeMine:${name}`, kept = globalThis.localStorage as Storage | undefined, ls = () => kept;
  // only a missing file is an empty space: a read that fails, or a file that won't parse, throws (retry later), never reads as empty
  const read = async (): Promise<File | null> => {
    const t = await s.read(name);
    if (t == null) return null;
    try { return JSON.parse(t); } catch { throw new Retryable("The sync file in your storage couldn't be read. Try again in a moment"); }
  };
  const mine = (): { rev: number; h: string } | null => { return tryParse(ls()?.getItem(MINE), null); };
  const hash = (b: string) => shaHex(new TextEncoder().encode(b), 32);
  return {
    async get() {
      const f = await read(), m = mine();
      if (!f) return { rev: 0 };
      return { rev: f.rev, blob: f.blob, ...(m && m.rev === f.rev && m.h !== f.h && { fork: true }) };
    },
    async put(rev, blob) {
      if (((await read())?.rev ?? 0) > rev) return false; // another device got there first: pull again
      const f = { rev: rev + 1, h: hash(blob), blob };
      await s.write(name, JSON.stringify(f));
      ls()?.setItem(MINE, JSON.stringify({ rev: f.rev, h: f.h }));
      await new Promise((ok) => setTimeout(ok, wait)); // let a write racing ours land, then check ours is the one that stands
      const got = await read();
      return !got || got.rev < f.rev || (got.rev === f.rev && got.h === f.h);
    },
  };
}
