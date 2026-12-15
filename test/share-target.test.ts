// Share into Utopia: the web manifest's share target and file handler, the service worker that takes a shared file, and where a shared thing goes.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { isAppFile } from "../packages/device/home";

vi.mock("../packages/device/device", () => ({ library: {} })); // routing needs no storage

const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
const app = JSON.parse(readFileSync("app.json", "utf8")).expo;

/** public/sw.js run against a fake worker scope: its fetch handler and the caches it wrote. */
const worker = () => {
  const on: Record<string, (e: unknown) => void> = {}, stored = new Map<string, Response>();
  const self = { location: new URL("https://example.test/base/sw.js"), addEventListener: (t: string, f: (e: unknown) => void) => (on[t] = f), skipWaiting() {}, clients: {} };
  const caches = { open: async () => ({ put: async (k: string, r: Response) => void stored.set(k, r), add: async () => undefined }), keys: async () => [], match: async () => undefined };
  new Function("self", "caches", readFileSync("public/sw.js", "utf8"))(self, caches);
  const post = async (form: FormData) => {
    let res: Promise<Response> | undefined;
    on.fetch({ request: new Request("https://example.test/base/share", { method: "POST", body: form }), respondWith: (r: Promise<Response>) => (res = r) });
    return res!;
  };
  return { post, stored };
};

describe("share target", () => {
  it("the manifest posts shares to /share and opens .json files with Utopia", () => {
    expect(manifest.share_target).toMatchObject({ action: "./share", method: "POST", enctype: "multipart/form-data", params: { title: "name", text: "text", url: "url" } });
    expect(manifest.share_target.params.files[0]).toMatchObject({ name: "file" });
    expect(manifest.file_handlers).toEqual([{ action: "./share", accept: { "application/json": [".json"] } }]);
  });

  it("phones take JSON files from the Share menu (Android) and files at all (iOS)", () => {
    const opts = app.plugins.find((p: unknown) => Array.isArray(p) && p[0] === "expo-share-intent")[1];
    expect(opts.androidIntentFilters).toContain("application/json");
    expect(opts.iosActivationRules.NSExtensionActivationSupportsFileWithMaxCount).toBe(1);
  });

  it("the service worker sends text and links on to /share", async () => {
    const { post, stored } = worker(), form = new FormData();
    form.set("text", "Look at this");
    form.set("url", "https://example.com/a?b=1");
    const res = await post(form);
    expect(res.status).toBe(303);
    const to = new URL(res.headers.get("location")!);
    expect(to.pathname).toBe("/base/share");
    expect(Object.fromEntries(to.searchParams)).toEqual({ text: "Look at this", url: "https://example.com/a?b=1" });
    expect(stored.size).toBe(0);
  });

  it("the service worker keeps a shared file and hands /share its address", async () => {
    const { post, stored } = worker(), form = new FormData();
    form.set("file", new File(['{"name":"Habits"}'], "habits.utopia.json", { type: "application/json" }));
    const to = new URL((await post(form)).headers.get("location")!);
    const file = to.searchParams.get("file")!;
    expect(to.searchParams.get("name")).toBe("habits.utopia.json");
    expect(file).toMatch(/^https:\/\/example\.test\/base\/shared\/[0-9a-z]+\/habits\.utopia\.json$/);
    expect(await stored.get(file)!.text()).toBe('{"name":"Habits"}');
    expect(isAppFile({ file, name: to.searchParams.get("name")! })).toBe(true);
  });
});

describe("where a shared thing goes", () => {
  it("an app file installs; anything else is dropped into a list on /share", () => {
    expect(isAppFile({ file: "file:///doc/lx3-habits.utopia.json", name: "habits.utopia.json" })).toBe(true);
    expect(isAppFile({ file: "blob:https://example.test/1234", name: "Habits.UTOPIA.JSON" })).toBe(true); // opened with Utopia on the web: the name says
    expect(isAppFile({ file: "file:///doc/a.utopia.json", name: "A shared title" })).toBe(true);
    expect(isAppFile({ file: "file:///doc/data.json", name: "data.json" })).toBe(false);
    expect(isAppFile({ file: "file:///doc/photo.jpg" })).toBe(false);
    expect(isAppFile({ text: "notes.utopia.json" })).toBe(false); // text naming a file is still text
  });
});
