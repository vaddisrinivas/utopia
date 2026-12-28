// Backups somewhere: to a Store (a mock here), newest first, trimmed to N, due on schedule, sealed with the sync code; OneDrive and Dropbox as Stores.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import type { Store } from "@utopia/sync/folder";
import { host, ls, mem, secrets } from "./backupWorld";

const { library } = await import("@utopia/device/device");
const { backupText, parseBackup } = await import("@utopia/device/backup");
const { autoBackup, backupTo, due, listBackups, plan, setPlan, timedName } = await import("@utopia/device/backups");
const { authed, dropboxStore, oneDriveStore } = await import("@utopia/sync/clouds");

const HOUR = 3_600_000, at = (d: number, h = 9) => new Date(2026, 11, d, h, 0, 0);

beforeEach(() => {
  ls.clear();
  secrets.clear();
  library.ids().forEach(library.remove);
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  library.save("habits", { habits: [{ id: "a", name: "Secret plan" }] });
});

describe("backups in a store", () => {
  it("one cut off halfway is never the newest backup, trims nothing, and goes once the next is whole", async () => {
    const s = mem(), text = backupText(false);
    const good = await backupTo(s, text, 1, at(1));
    const whole = s.write;
    s.write = (n, t) => { s.f.set(n, t.slice(0, 40)); return new Promise(() => undefined); }; // the system stops Utopia here
    void backupTo(s, text, 1, at(2));
    void backupTo(s, text, 1, at(2, 10));
    await Promise.resolve();
    expect(s.f.size).toBe(3);
    expect(await listBackups(s)).toEqual([good]);
    s.write = whole;
    const next = await backupTo(s, text, 2, at(3));
    expect(await listBackups(s)).toEqual([next, good]);
    expect(s.f.size).toBe(2);
  });
  it("one cut off halfway in one place is no backup there either after a backup to another place", async () => {
    const [a, b] = [mem(), mem()], text = backupText(false), whole = a.write, good = await backupTo(a, text, 5, at(1));
    a.write = (n, t) => { a.f.set(n, t.slice(0, 40)); return new Promise(() => undefined); };
    void backupTo(a, text, 5, at(2)); await Promise.resolve();
    await backupTo(b, text, 5, at(3));
    expect(await listBackups(a)).toEqual([good]);
    a.write = whole;
    const next = await backupTo(a, text, 5, at(4));
    expect([...a.f.keys()].filter((n) => n.startsWith("utopia-backup"))).toEqual([good, next]); // and it goes once that place is used again
  });
  it("writes one timed file next to the library's own files and leaves those alone", async () => {
    const s = mem({ "utopia.json": "{}", "habits.data.json": "{}" });
    const name = await backupTo(s, backupText(), 10, at(9, 7));
    expect(name).toBe(timedName(at(9, 7)));
    expect(name).toMatch(/^utopia-backup-2026-12-09-070000\.json$/);
    expect(parseBackup(s.f.get(name)!).apps.habits).toBeTruthy();
    expect(s.f.has("utopia.json") && s.f.has("habits.data.json")).toBe(true);
  });

  it("lists backups newest first; a day's export sorts as that midnight; other files don't count", async () => {
    const s = mem({ "utopia-backup-2026-12-08.json": "", "utopia-backup-2026-12-08-230000.json": "", "utopia-backup-2026-12-09-010203.json": "", "utopia-backup-x.json": "", "notes.utopia.json": "" });
    expect(await listBackups(s)).toEqual(["utopia-backup-2026-12-09-010203.json", "utopia-backup-2026-12-08-230000.json", "utopia-backup-2026-12-08.json"]);
  });

  it("keeps the newest N: older ones go through remove (the service's trash)", async () => {
    const s = mem({ "photo.jpg": "x" });
    for (let d = 1; d <= 12; d++) await backupTo(s, backupText(), 10, at(d));
    const left = await listBackups(s);
    expect(left).toHaveLength(10);
    expect(left[0]).toBe(timedName(at(12)));
    expect(s.trash).toEqual([timedName(at(1)), timedName(at(2))]);
    expect(s.f.has("photo.jpg")).toBe(true);
  });

  it("leaves another device's backups alone, however many of its own it trims", async () => {
    const theirs = "utopia-backup-2026-11-01-090000.json", s = mem({ [theirs]: "{}" });
    for (let d = 1; d <= 3; d++) await backupTo(s, backupText(), 2, at(d));
    expect(s.trash).toEqual([timedName(at(1))]);
    expect(s.f.has(theirs)).toBe(true);
  });

  it("refuses when what it wrote doesn't read back", async () => {
    const s = mem();
    s.read = async () => null;
    await expect(backupTo(s, "{}")).rejects.toThrow(/Couldn't save/);
  });
});

describe("automatic backups", () => {
  const now = at(9).getTime();
  it("due: daily, weekly (an hour's slack), never off or to a file, not again within an hour of a failure", () => {
    const p = { ...plan(), to: "folder" as const };
    expect(due({ ...p, every: "off" }, now)).toBe(false);
    expect(due({ ...p, every: "day", to: "file" }, now)).toBe(false);
    expect(due({ ...p, every: "day" }, now)).toBe(true); // never backed up
    expect(due({ ...p, every: "day", last: { at: now - 2 * HOUR, to: "x" } }, now)).toBe(false);
    expect(due({ ...p, every: "day", last: { at: now - 23.5 * HOUR, to: "x" } }, now)).toBe(true);
    expect(due({ ...p, every: "week", last: { at: now - 3 * 24 * HOUR, to: "x" } }, now)).toBe(false);
    expect(due({ ...p, every: "week", last: { at: now - 7 * 24 * HOUR, to: "x" } }, now)).toBe(true);
    expect(due({ ...p, every: "day", fail: { at: now - HOUR / 2, msg: "" } }, now)).toBe(false);
    expect(due({ ...p, every: "day", fail: { at: now - 2 * HOUR, msg: "" } }, now)).toBe(true);
  });

  it("runs once when due, says when and where, and not again until the next period", async () => {
    const s = mem();
    host.folder = s;
    ls.set("utopia:folderName", "Google Drive");
    setPlan({ to: "folder", every: "day" });
    expect(await autoBackup(now)).toBe(true);
    expect(await listBackups(s)).toHaveLength(1);
    expect(plan().last).toMatchObject({ to: "Google Drive" });
    expect(await autoBackup(now + HOUR)).toBe(false);
  });

  it("never runs with an empty library, and a missing folder is a failure it retries later", async () => {
    host.folder = null;
    setPlan({ to: "folder", every: "day" });
    expect(await autoBackup(now)).toBe(false);
    expect(plan().fail?.msg).toMatch(/Connect/);
    const s = mem();
    host.folder = s;
    library.ids().forEach(library.remove);
    expect(await autoBackup(now + 2 * HOUR)).toBe(false);
    expect(s.f.size).toBe(0);
  });
});

describe("encrypted with the sync code", () => {
  it("hides the contents and opens on a device with the same code only", () => {
    secrets.set("sync", JSON.stringify({ relay: "", code: "abcd-efgh-ijkl" }));
    const text = backupText(true);
    expect(text).not.toContain("Secret plan");
    expect(parseBackup(text).data.habits).toEqual({ habits: [{ id: "a", name: "Secret plan" }] });
    secrets.set("sync", JSON.stringify({ relay: "", code: "zzzz-zzzz-zzzz" }));
    expect(() => parseBackup(text)).toThrow(/another sync code/);
  });
});

describe("OneDrive and Dropbox", () => {
  const signedIn = (until = Date.now() + HOUR) => secrets.set("clouds", JSON.stringify({ onedrive: { oauth: true, user: "client", token: "old", refresh: "r1", until }, dropbox: { oauth: true, user: "client", token: "tok", until } }));

  it("renews an expired OneDrive token first and keeps the new one", async () => {
    signedIn(Date.now() - 1);
    const calls: string[] = [];
    const f = (async (url: string, init: RequestInit = {}) => {
      calls.push(`${init.method ?? "GET"} ${url.split("?")[0]} ${(init.headers as Record<string, string>)?.authorization ?? ""}`);
      if (url.endsWith("/token")) return Response.json({ access_token: "new", refresh_token: "r2", expires_in: 3600 });
      return Response.json({ value: [{ name: "utopia-backup-2026-12-09.json", file: {} }, { name: "Sub", folder: {} }] });
    }) as typeof fetch;
    expect(await oneDriveStore(authed("onedrive", f)).list()).toEqual(["utopia-backup-2026-12-09.json"]);
    expect(calls[1]).toBe("GET https://graph.microsoft.com/v1.0/me/drive/special/approot/children Bearer new");
    expect(JSON.parse(secrets.get("clouds")!).onedrive).toMatchObject({ token: "new", refresh: "r2" });
  });

  it("Dropbox: lists every page, a missing file reads as null, writes overwrite in the app folder", async () => {
    signedIn();
    const sent: { url: string; arg?: string; body?: string }[] = [];
    const f = (async (url: string, init: RequestInit = {}) => {
      const h = init.headers as Record<string, string>;
      sent.push({ url, arg: h["dropbox-api-arg"], body: typeof init.body === "string" ? init.body : undefined });
      if (url.endsWith("list_folder")) return Response.json({ entries: [{ ".tag": "file", name: "a.json" }], has_more: true, cursor: "c" });
      if (url.endsWith("list_folder/continue")) return Response.json({ entries: [{ ".tag": "folder", name: "x" }, { ".tag": "file", name: "b.json" }], has_more: false });
      if (url.endsWith("download")) return new Response("{}", { status: 409 });
      return Response.json({});
    }) as typeof fetch;
    const s = dropboxStore(authed("dropbox", f));
    expect(await s.list()).toEqual(["a.json", "b.json"]);
    expect(await s.read("gone.json")).toBeNull();
    await s.write("café.json", "{}");
    expect(sent.at(-1)!.arg).toBe('{"path":"/caf\\u00e9.json","mode":"overwrite","mute":true}');
  });
});
