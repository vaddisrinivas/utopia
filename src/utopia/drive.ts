// Google Drive as your folder: one folder named Utopia, through Drive's own API with plain fetch.
// Scope drive.file only: Utopia sees the files it made and nothing else in your Drive. A public client: no secret anywhere.
import type { Store } from "./folder";

const API = "https://www.googleapis.com/drive/v3/files", UPLOAD = "https://www.googleapis.com/upload/drive/v3/files", DIR = "application/vnd.google-apps.folder";
export const SCOPE = "https://www.googleapis.com/auth/drive.file";

/** The access token is a secret: memory only, never storage, a snapshot, the log or the folder. Gone on reload. */
let now: { token: string; until: number } | null = null;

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
  const query = (q: string, page = "") => `${API}?q=${encodeURIComponent(q)}&fields=nextPageToken,files(id,name)&orderBy=createdTime&pageSize=1000&spaces=drive${page && `&pageToken=${encodeURIComponent(page)}`}`;
  let dir: Promise<string> | undefined, ids: Map<string, string> | undefined;
  const folder = () => (dir ??= (async () => {
    if (memo.folder) return memo.folder;
    const found: string | undefined = (await (await call(query(`name = 'Utopia' and mimeType = '${DIR}' and trashed = false`))).json()).files?.[0]?.id;
    return (memo.folder = found ?? (await (await call(`${API}?fields=id`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Utopia", mimeType: DIR }) })).json()).id as string);
  })().catch((e) => ((dir = undefined), Promise.reject(e))));
  const scan = async () => {
    const id = await folder(), map = new Map<string, string>();
    let page = "";
    do {
      const r = await (await call(query(`'${id}' in parents and mimeType != '${DIR}' and trashed = false`, page))).json();
      for (const f of r.files ?? []) if (!map.has(f.name)) map.set(f.name, f.id); // same-named copies: the oldest, as on every device
      page = r.nextPageToken ?? "";
    } while (page);
    return (ids = map);
  };
  const idOf = async (n: string) => (ids ?? (await scan())).get(n);
  const get = async <T,>(n: string, as: (r: Response) => Promise<T>) => {
    const id = await idOf(n);
    return id ? call(`${API}/${id}?alt=media`).then(as, (e) => (e.status === 404 ? null : Promise.reject(e))) : null;
  };
  const put = async (n: string, data: string | Uint8Array, type: string) => {
    const id = await idOf(n), b = `utopia-${Math.random().toString(36).slice(2)}`;
    const meta = id ? {} : { name: n, parents: [await folder()] };
    const head = `--${b}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\ncontent-type: ${type}\r\n\r\n`, tail = `\r\n--${b}--`;
    const body = typeof data === "string" ? head + data + tail : new Blob([head, data as Uint8Array<ArrayBuffer>, tail]); // a media file's bytes go up as they are
    const r = await call(`${id ? `${UPLOAD}/${id}` : UPLOAD}?uploadType=multipart&fields=id`, { method: id ? "PATCH" : "POST", headers: { "content-type": `multipart/related; boundary=${b}` }, body });
    if (!id) ids?.set(n, (await r.json()).id);
  };
  return {
    name: "Google Drive",
    list: async () => [...(await scan()).keys()],
    read: (n) => get(n, (r) => r.text()),
    write: (n, t) => put(n, t, "application/json"),
    readBytes: (n) => get(n, async (r) => new Uint8Array(await r.arrayBuffer())),
    writeBytes: (n, b, mime) => put(n, b, mime),
    // to Drive's trash, not gone: a removed app can still be fished out for 30 days
    remove: async (n) => {
      const id = await idOf(n);
      if (!id) return;
      await call(`${API}/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ trashed: true }) });
      ids?.delete(n);
    },
    // a blob URL: a link with the token in it could end up in an app's data and sync
    url: async (n) => {
      const id = await idOf(n);
      return id ? URL.createObjectURL(await (await call(`${API}/${id}?alt=media`)).blob()) : "";
    },
  };
};

type Token = { access_token: string; expires_in: number; error?: string };
type Gis = { accounts: { oauth2: { initTokenClient(c: object): { requestAccessToken(): void }; hasGrantedAllScopes(r: Token, ...s: string[]): boolean } } };
const held = new Map<string, { token: string; until: number }>(); // connectors' Google tokens (connectors.ts), by scopes: memory only, like Drive's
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

/** A new token. prompt "" may open Google's window (it asks for consent only the first time); "none" shows nothing and fails instead. */
const token = (client: string, prompt: "" | "none", scope = SCOPE, what = "Google Drive") => load().then((g) => new Promise<string>((ok, no) => {
  if (prompt === "none") setTimeout(() => no(new Error("Google didn't answer")), 30_000);
  g.accounts.oauth2.initTokenClient({
    client_id: client, scope, prompt,
    callback: (r: Token) => {
      if (r.error || !g.accounts.oauth2.hasGrantedAllScopes(r, ...scope.split(" "))) return no(new Error(`${what} access wasn't given`));
      const t = { token: r.access_token, until: Date.now() + r.expires_in * 1000 };
      if (scope === SCOPE) now = t;
      else held.set(scope, t);
      ok(r.access_token);
    },
    error_callback: (e: { type?: string }) => no(new Error(e.type === "popup_failed_to_open" ? "The browser blocked Google's sign-in window. Tap again." : "Google sign-in was closed")),
  }).requestAccessToken();
}));

/** Drive is on: utopia:drive holds the client id (public, not a secret) it signed in with, so renewals need no app.json. */
const client = () => globalThis.localStorage.getItem("utopia:drive") ?? "";
export const driveOn = () => !!client();
export const forgetDrive = () => ((now = null), (quiet = false), delete memo.folder, globalThis.localStorage.removeItem("utopia:drive"));

/** Settings' Connect (a tap, so Google's window may open). Drive becomes the folder; its first round has no base, so nothing reads as deleted. */
export async function connectDrive(clientId: string) {
  forgetDrive(); // maybe another Google account: find its own folder
  await token(clientId, "");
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
  let t = now && now.until - Date.now() > 300_000 ? now.token : null;
  if (!t && (ask || !quiet)) t = ask ? await token(client(), "") : await token(client(), "none").catch(() => ((quiet = true), null));
  if (t) quiet = false;
  return t ? driveStore(t, memo) : null;
}

/** A Google token for a connector's scopes (web only, like Drive): held in memory, renewed without a window while it can, Google's window on a tap (`ask`). */
export async function googleAccess(client: string, scopes: string[], what: string, ask = false) {
  const scope = scopes.join(" "), h = held.get(scope);
  if (h && h.until - Date.now() > 300_000) return h.token;
  return ask ? token(client, "", scope, what) : token(client, "none", scope, what).catch(() => Promise.reject(new Error(`Connect ${what} again in Settings → Connections`)));
}
export const forgetGoogle = (scopes: string[]) => void held.delete(scopes.join(" "));
