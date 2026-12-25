// Drime (drime.cloud) as your folder: one folder named Utopia in your personal space, through Drime's documented API
// (packages/drime/openapi.yaml) with plain fetch. Loaded only once Drime is in use (packages/sync/drime.ts), so it never
// weighs on start-up. Your own access token, kept by secrets.ts: never in a URL, the log, a snapshot or the folder.
import { drime, DrimeError, type FileEntry } from "./client";

const ME = 0; // the personal workspace
const PAGE = 500;

/** A folder, wherever it lives: text for the library's JSON, bytes for media files. */
export type Store = {
  name: string; list(): Promise<string[]>; read(n: string): Promise<string | null>; write(n: string, t: string): Promise<void>;
  readBytes(n: string): Promise<Uint8Array | null>; writeBytes(n: string, b: Uint8Array, mime: string): Promise<void>; remove(n: string): Promise<void>; url(n: string): Promise<string>;
};
/** The account a token belongs to: Settings checks a pasted token with it before keeping it. */
export const drimeUser = async (token: string, f?: typeof fetch) => (await drime(token, { fetch: f })<{ user: { id: number; email?: string } }>("GET", "/users/me")).user;

/**
 * The Utopia folder in Drime as a Store. The folder is looked up by name at the top, oldest first (two devices that
 * each made one agree on the same); `memo` keeps its id between rounds. Drime has no documented overwrite, so a write
 * uploads a new copy and then trashes the old one (as rclone does): when a name has copies, every device takes the newest.
 */
export const drimeStore = (token: string, memo: { folder?: number } = {}, f?: typeof fetch): Store => {
  const call = drime(token, { fetch: f });
  const entries = async (query: { type?: string; folderId?: string }) => {
    const out: FileEntry[] = [];
    for (let page = 1; ; page++) {
      const r = await call<{ data?: FileEntry[]; current_page?: number; last_page?: number }>("GET", "/drive/file-entries", { query: { ...query, workspaceId: ME, perPage: PAGE, page } });
      if ((r.current_page ?? page) !== page) throw new Error("The Utopia folder in Drime has more files than Drime will list"); // it serves its last page again
      out.push(...(r.data ?? []));
      if (!r.last_page || page >= r.last_page) return out;
    }
  };
  let dir: Promise<number> | undefined, ids: Map<string, FileEntry[]> | undefined; // every copy of a name, newest first
  const folder = () => (dir ??= (async () => {
    if (memo.folder) return memo.folder;
    const found = (await entries({ type: "folder" })).filter((e) => e.type === "folder" && e.name === "Utopia" && !e.parent_id).sort((a, b) => a.id - b.id)[0];
    return (memo.folder = found?.id ?? (await call("POST", "/folders", { query: { workspaceId: ME }, json: { name: "Utopia", parentId: null } })).folder.id);
  })().catch((e) => ((dir = undefined), Promise.reject(e))));
  const scan = async (again = true): Promise<Map<string, FileEntry[]>> => {
    const id = await folder();
    const all = await entries({ folderId: String(id) }).catch((e) => {
      if (!(again && e instanceof DrimeError && e.status === 404)) throw e;
      delete memo.folder; // the folder went away (deleted on the web): find or make it again
      dir = undefined;
      return null;
    });
    if (!all) return scan(false);
    const map = new Map<string, FileEntry[]>();
    for (const e of all.sort((a, b) => b.id - a.id)) if (e.type !== "folder" && e.name && e.parent_id === id) map.set(e.name, [...(map.get(e.name) ?? []), e]);
    return (ids = map);
  };
  const copies = async (n: string) => (ids ?? (await scan())).get(n) ?? [];
  // gone since the listing: replaced by a newer copy (another device wrote it), so look once more
  const get = async (n: string, again = true): Promise<Response | null> => {
    const e = (await copies(n))[0];
    const r = e?.hash ? await call<Response>("GET", `/file-entries/download/${encodeURIComponent(e.hash)}`, { raw: true }).catch((x) => (x instanceof DrimeError && x.status === 404 ? null : Promise.reject(x))) : null;
    return r || !e || !again ? r : (await scan(), get(n, false));
  };
  const trash = (e: FileEntry) => call("POST", "/file-entries/delete", { json: { entryIds: [e.id], deleteForever: false } }); // Drime's trash, not gone
  const put = async (n: string, data: Uint8Array) => {
    const old = await copies(n);
    const r = await call<{ fileEntry?: FileEntry }>("POST", "/uploads", { form: { file: data, parentId: await folder(), relativePath: n, workspaceId: ME } });
    if (!r.fileEntry?.id) throw new Error(`Drime didn't keep ${n}`);
    ids?.set(n, [r.fileEntry]);
    for (const e of old) await trash(e).catch(() => undefined); // left over, the newer copy still wins everywhere
  };
  return {
    name: "Drime",
    list: async () => [...(await scan()).keys()],
    read: async (n) => (await get(n))?.text() ?? null,
    write: (n, t) => put(n, new TextEncoder().encode(t)),
    readBytes: async (n) => {
      const r = await get(n);
      return r && new Uint8Array(await r.arrayBuffer());
    },
    writeBytes: (n, b) => put(n, b),
    remove: async (n) => {
      // every copy, oldest first: one left behind would be read as the file again, and a failure here leaves the newest
      for (const e of [...(await copies(n))].reverse()) await trash(e);
      ids?.delete(n);
    },
    // a blob URL, as for Drive: a link that needs the token could end up in an app's data and sync. Phones have none: "".
    url: async (n) => {
      const r = await get(n);
      try {
        return r ? URL.createObjectURL(await r.blob()) : "";
      } catch {
        return "";
      }
    },
  };
};
