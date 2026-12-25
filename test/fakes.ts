// Fake cloud services for tests: Google Drive v3 and Drime, in memory, as `fetch`. Shared by drive.test, drime.test and storage-backends.test.
import { expect } from "vitest";

const Plain = Response; // as a browser has it: a relay started in the same test puts its own in the global place, and that one can't be watched (packages/net/fetch.ts)

/** Google Drive v3 in memory, as `fetch`: the calls driveStore makes, with drive.file's view (this app's files only). */
export type F = { id: string; name: string; mimeType: string; parents: string[]; trashed: boolean; body: string; bin?: boolean };
export const DIR = "application/vnd.google-apps.folder";
export const drive = (files: F[] = []) => {
  const calls: string[] = [], fail = { when: (_m: string, _p: string) => false };
  let n = 0;
  const clause = (c: string): ((f: F) => boolean) => {
    let m: RegExpMatchArray | null;
    if ((m = c.match(/^name = '([^']*)'$/))) return (f) => f.name === m![1];
    if ((m = c.match(/^mimeType (!?=) '([^']*)'$/))) return (f) => (f.mimeType === m![2]) === (m![1] === "=");
    if (c === "trashed = false") return (f) => !f.trashed;
    if ((m = c.match(/^'([^']+)' in parents$/))) return (f) => f.parents.includes(m![1]);
    throw new Error(`fake Drive can't read: ${c}`);
  };
  const fetch = async (url: string | URL, init: RequestInit = {}) => {
    const u = new URL(String(url)), method = init.method ?? "GET", id = u.pathname.match(/\/files\/([^/]+)$/)?.[1];
    const bin = init.body instanceof Blob, body = bin ? Buffer.from(await (init.body as Blob).arrayBuffer()).toString("latin1") : String(init.body ?? ""); // a media upload: bytes as latin1
    calls.push(`${method} ${u.pathname.replace(/\/files\/[^/]+$/, "/files/:id")}${u.searchParams.has("q") ? ` ${u.searchParams.get("q")}` : ""}`);
    if ((init.headers as Record<string, string>)?.authorization !== "Bearer tok") return new Response(null, { status: 401 });
    if (fail.when(method, u.pathname)) return new Response("{}", { status: 500 });
    const file = id && files.find((f) => f.id === id);
    if (id && !file) return new Response("{}", { status: 404 });
    if (method === "GET" && file) return u.searchParams.get("alt") === "media" ? new Response(file.bin ? Buffer.from(file.body, "latin1") : file.body) : Response.json({ id: file.id, name: file.name });
    if (method === "GET") {
      const tests = u.searchParams.get("q")!.split(" and ").map(clause), from = Number(u.searchParams.get("pageToken") ?? 0);
      const hits = files.filter((f) => tests.every((t) => t(f))), page = hits.slice(from, from + 2); // tiny pages, so paging is exercised
      return Response.json({ files: page.map((f) => ({ id: f.id, name: f.name })), ...(from + 2 < hits.length && { nextPageToken: String(from + 2) }) });
    }
    if (u.pathname.startsWith("/upload/")) {
      expect(u.searchParams.get("uploadType")).toBe("multipart");
      const b = String((init.headers as Record<string, string>)["content-type"]).match(/boundary=(.+)$/)![1];
      const parts = body.split(`--${b}`).slice(1, 3), [meta, media] = parts.map((p) => p.slice(p.indexOf("\r\n\r\n") + 4, -2));
      const mimeType = parts[1].match(/content-type: ([^\r]+)/)![1]; // Drive takes the media part's type
      if (file) return Object.assign(file, { body: media, bin, mimeType }), Response.json({ id: file.id });
      const f = { id: `f${++n}`, mimeType, trashed: false, ...JSON.parse(meta), body: media, bin };
      return files.push(f), Response.json({ id: f.id });
    }
    if (method === "POST") {
      const f = { id: `d${++n}`, parents: ["root"], trashed: false, body: "", ...JSON.parse(body) };
      return files.push(f), Response.json({ id: f.id });
    }
    const hidden = file && file.parents.includes("appDataFolder"); // no trash there
    if (method === "DELETE" && file) return files.splice(files.indexOf(file), 1), new Plain(null, { status: 204 });
    if (method === "PATCH" && hidden && JSON.parse(body).trashed) return Response.json({ error: { errors: [{ reason: "notSupportedForAppDataFolderFiles" }] } }, { status: 403 });
    if (method === "PATCH" && file) return Object.assign(file, JSON.parse(body)), Response.json({ id: file.id });
    return new Response(null, { status: 400 });
  };
  return { files, calls, fail, fetch };
};

/** Drime's API in memory, as `fetch`: the calls drimeStore makes (packages/drime/openapi.yaml), tiny pages so paging is exercised. */
export type E = { id: number; name: string; type: string; parent_id: number | null; hash: string; body: Uint8Array; trashed: boolean };
export const API = "https://app.drime.cloud/api/v1";
export const fake = () => {
  const entries: E[] = [], calls: string[] = [], urls: string[] = [], fail = { when: (_m: string, _p: string) => false };
  let n = 100;
  const add = (e: Partial<E> & { name: string }) => { const x: E = { id: ++n, type: "file", parent_id: null, hash: Buffer.from(`${n}|x`).toString("base64url"), body: new Uint8Array(), trashed: false, ...e }; entries.push(x); return x; };
  const json = (e: E) => ({ id: e.id, name: e.name, type: e.type, parent_id: e.parent_id, hash: e.hash, file_size: e.body.length });
  const fetch = async (url: RequestInfo | URL, init: RequestInit = {}) => {
    const u = new URL(String(url)), method = init.method ?? "GET", path = u.pathname.replace("/api/v1", ""), q = u.searchParams;
    urls.push(String(url));
    calls.push(`${method} ${path.replace(/\/download\/.+$/, "/download/:hash")}${q.has("folderId") ? " in folder" : q.get("type") === "folder" ? " folders" : ""}`);
    expect(u.origin + u.pathname.slice(0, 7)).toBe(API);
    if ((init.headers as Record<string, string>)?.authorization !== "Bearer tok") return Response.json({ message: "Unauthenticated." }, { status: 401 });
    if (fail.when(method, path)) return Response.json({ message: "Server Error" }, { status: 500 });
    const live = entries.filter((e) => !e.trashed);
    if (method === "GET" && path === "/users/me") return Response.json({ user: { id: 1, email: "me@example.com" }, status: "success" });
    if (method === "GET" && path === "/drive/file-entries") {
      expect(q.get("workspaceId")).toBe("0");
      const folder = q.get("folderId") ? Number(q.get("folderId")) : null;
      if (folder !== null && !live.some((e) => e.id === folder && e.type === "folder")) return Response.json({ message: "No query results" }, { status: 404 });
      const hits = live.filter((e) => e.parent_id === folder && (!q.get("type") || e.type === q.get("type")));
      const per = 2, page = Number(q.get("page") ?? 1), last = Math.max(1, Math.ceil(hits.length / per));
      return Response.json({ data: hits.slice((page - 1) * per, page * per).map(json), current_page: Math.min(page, last), last_page: last, per_page: per, total: hits.length });
    }
    if (method === "POST" && path === "/folders") {
      expect(q.get("workspaceId")).toBe("0");
      const b = JSON.parse(String(init.body));
      return Response.json({ status: "success", folder: json(add({ name: b.name, type: "folder", parent_id: b.parentId })) });
    }
    if (method === "POST" && path === "/uploads") {
      const form = await new Response(init.body as Uint8Array<ArrayBuffer>, { headers: { "content-type": String((init.headers as Record<string, string>)["content-type"]) } }).formData() as unknown as { get(k: string): File | string | null };
      const file = form.get("file") as File;
      expect([form.get("workspaceId"), file.name]).toEqual(["0", form.get("relativePath")]);
      return Response.json({ status: "success", fileEntry: json(add({ name: String(form.get("relativePath")), parent_id: Number(form.get("parentId")), body: new Uint8Array(await file.arrayBuffer()) })) }, { status: 201 });
    }
    const dl = path.match(/^\/file-entries\/download\/(.+)$/);
    if (method === "GET" && dl) {
      const e = live.find((x) => x.hash === dl[1]);
      return e ? new Response(e.body as Uint8Array<ArrayBuffer>) : Response.json({ message: "No query results" }, { status: 404 });
    }
    if (method === "POST" && path === "/file-entries/delete") {
      const b = JSON.parse(String(init.body));
      expect(b.deleteForever).toBe(false);
      for (const e of entries) if (b.entryIds.includes(e.id)) e.trashed = true;
      return Response.json({ status: "success" });
    }
    return new Response(null, { status: 400 });
  };
  return { entries, calls, urls, fail, fetch, add };
};
