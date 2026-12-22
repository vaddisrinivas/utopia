// OneDrive and Dropbox as places for backups: each in its own app folder (Apps/<your app's name>), through the service's
// API with plain fetch. Sign-in is the connectors' OAuth with PKCE (oauth.ts): a public client, no secret anywhere. The
// client id is brand.json's `connectors.onedrive` / `connectors.dropbox`, else one you register and paste in Settings.
// The tokens are kept as the `clouds` secret, and stay on this device (secrets never sync, commit 8d577fb5d).
import { BRAND } from "@utopia/util/brand";
import type { Connector, Cred } from "@utopia/runtime/connector";
import type { Store } from "./folder";
import { signIn } from "@utopia/runtime/oauth";
import { secret, setSecret } from "@utopia/net/secrets";
import { netFetch } from "@utopia/net/fetch";
const fetch = netFetch("clouds");

export type Cloud = "onedrive" | "dropbox";
const oauth = (id: Cloud, name: string, authorize: string, token: string, scopes?: string[], params?: Record<string, string>): Connector =>
  ({ id, name, base: "ask", auth: { type: "oauth", oauth: { authorize, token, clientId: "ask", scopes, params } }, ops: {} });
/** Microsoft Graph, app folder only (special/approot): Utopia sees nothing else in your OneDrive. `common`: personal and work accounts. */
const MS = "https://login.microsoftonline.com/common/oauth2/v2.0";
export const CLOUDS: Record<Cloud, Connector> = {
  onedrive: oauth("onedrive", "OneDrive", `${MS}/authorize`, `${MS}/token`, ["Files.ReadWrite.AppFolder", "offline_access"]),
  // the app's own permissions (set in Dropbox's console, App folder access) apply: no scope asked; offline gives a refresh token
  dropbox: oauth("dropbox", "Dropbox", "https://www.dropbox.com/oauth2/authorize", "https://api.dropboxapi.com/oauth2/token", undefined, { token_access_type: "offline" }),
};

const creds = (): Partial<Record<Cloud, Cred>> => { try { return JSON.parse(secret("clouds")) ?? {}; } catch { return {}; } };
const keep = (k: Cloud, c: Cred | null) => { const all = creds(); if (c) all[k] = c; else delete all[k]; setSecret("clouds", Object.keys(all).length ? JSON.stringify(all) : ""); };
export const cloudOn = (k: Cloud) => !!creds()[k]?.token;
export const forgetCloud = (k: Cloud) => keep(k, null);
/** The baked client id, if this build has one; otherwise Settings asks for yours. */
export const bakedClient = (k: Cloud) => BRAND.clouds?.[k] ?? "";

/** Settings' Connect (a tap): the service's sign-in page, then the tokens are kept. */
export async function connectCloud(k: Cloud, clientId = bakedClient(k)) {
  if (!clientId.trim()) throw new Error(`Enter your ${CLOUDS[k].name} app's client id`);
  keep(k, await signIn(CLOUDS[k], clientId.trim()));
  return CLOUDS[k].name;
}

/** fetch with the account's token: renewed when it has run out (or is about to), and once more on a 401. Tokens never leave the secret. */
export const authed = (k: Cloud, f: typeof fetch = (...a) => fetch(...a)) => {
  const c = CLOUDS[k], again = () => new Error(`Connect ${c.name} again in Settings → Backup`);
  const renew = async (cred: Cred) => {
    if (!cred.refresh) throw again();
    const r = await f(c.auth.oauth!.token, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: cred.refresh, client_id: cred.user ?? "" }).toString() });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || typeof j.access_token !== "string") throw again();
    const next: Cred = { ...cred, token: j.access_token, refresh: j.refresh_token ?? cred.refresh, until: Date.now() + (Number(j.expires_in) || 3600) * 1000 }; // Microsoft rotates the refresh token, Dropbox keeps it
    keep(k, next);
    return next;
  };
  return async (url: string, init: RequestInit = {}, ok: number[] = []) => {
    let cred = creds()[k];
    if (!cred?.token) throw again();
    if (cred.until && cred.until - 60_000 < Date.now()) cred = await renew(cred);
    const go = (t: Cred) => f(url, { ...init, headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${t.token}` } });
    let r = await go(cred);
    if (r.status === 401) r = await go(await renew(cred));
    if (!r.ok && !ok.includes(r.status)) throw Object.assign(new Error(`${c.name} said ${r.status}`), { status: r.status });
    return r;
  };
};
type Call = ReturnType<typeof authed>;
const blobUrl = async (r: Response | null) => (r?.ok ? URL.createObjectURL(await r.blob()) : ""); // a link with the token in it could end up in an app's data
const bytes = async (r: Response) => (r.ok ? new Uint8Array(await r.arrayBuffer()) : null);

/** OneDrive's app folder. Deleting sends a file to OneDrive's recycle bin. */
export const oneDriveStore = (call: Call): Store => {
  const ROOT = "https://graph.microsoft.com/v1.0/me/drive/special/approot", at = (n: string) => `${ROOT}:/${encodeURIComponent(n)}`;
  const get = (n: string) => call(`${at(n)}:/content`, {}, [404]);
  const put = async (n: string, body: BodyInit, type: string) => void (await call(`${at(n)}:/content`, { method: "PUT", body, headers: { "content-type": type } }));
  return {
    name: "OneDrive",
    list: async () => {
      const out: string[] = [];
      for (let url: string | undefined = `${ROOT}/children?$select=name,file&$top=999`; url; ) {
        const j: { value?: { name: string; file?: object }[]; "@odata.nextLink"?: string } = await (await call(url)).json();
        out.push(...(j.value ?? []).filter((x) => x.file).map((x) => x.name));
        url = j["@odata.nextLink"];
      }
      return out;
    },
    read: async (n) => { const r = await get(n); return r.ok ? r.text() : null; },
    write: (n, t) => put(n, t, "application/json"),
    readBytes: async (n) => bytes(await get(n)),
    writeBytes: (n, b, mime) => put(n, b as Uint8Array<ArrayBuffer>, mime),
    remove: async (n) => void (await call(at(n), { method: "DELETE" }, [404])),
    url: async (n) => blobUrl(await get(n)),
  };
};

/** Dropbox's app folder. A deleted file can be restored from Dropbox's deleted files for 30 days or more. */
export const dropboxStore = (call: Call): Store => {
  const RPC = "https://api.dropboxapi.com/2/files/", CONTENT = "https://content.dropboxapi.com/2/files/";
  const arg = (o: object) => JSON.stringify(o).replace(/[\u007f-￿]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`); // an HTTP header is ASCII only
  const rpc = async (op: string, body: object, ok: number[] = []) => call(RPC + op, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, ok);
  const get = (n: string) => call(`${CONTENT}download`, { method: "POST", headers: { "dropbox-api-arg": arg({ path: `/${n}` }) } }, [409]); // 409: not there
  const put = async (n: string, body: BodyInit) => void (await call(`${CONTENT}upload`, { method: "POST", body, headers: { "content-type": "application/octet-stream", "dropbox-api-arg": arg({ path: `/${n}`, mode: "overwrite", mute: true }) } }));
  return {
    name: "Dropbox",
    list: async () => {
      const out: string[] = [];
      let j = await (await rpc("list_folder", { path: "" })).json();
      for (;;) {
        out.push(...(j.entries ?? []).filter((e: { ".tag": string }) => e[".tag"] === "file").map((e: { name: string }) => e.name));
        if (!j.has_more) return out;
        j = await (await rpc("list_folder/continue", { cursor: j.cursor })).json();
      }
    },
    read: async (n) => { const r = await get(n); return r.ok ? r.text() : null; },
    write: (n, t) => put(n, t),
    readBytes: async (n) => bytes(await get(n)),
    writeBytes: (n, b) => put(n, b as Uint8Array<ArrayBuffer>),
    remove: async (n) => void (await rpc("delete_v2", { path: `/${n}` }, [409])),
    url: async (n) => blobUrl(await get(n)),
  };
};

/** The account as a Store, or null when it isn't connected. */
export const openCloud = (k: Cloud, f?: typeof fetch): Store | null => (cloudOn(k) ? (k === "onedrive" ? oneDriveStore : dropboxStore)(authed(k, f)) : null);
