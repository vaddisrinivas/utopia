// @vitest-environment jsdom
// The Notion bridge: what an import installs, what Sign in with Notion sends and says, and what an export to Notion makes and reports.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canDismiss: () => false } }));
let answer: { type: string; params: Record<string, string> } = { type: "success", params: { code: "c0de" } };
vi.doMock("expo-auth-session", () => ({ AuthRequest: class { promptAsync = async () => answer; } }));
const { library } = await import("@utopia/device/device");
const { parsePackage } = await import("@utopia/runtime/package");
const { NotionApi } = await import("@utopia/blocks/notionApi");
const { install, oauthToken, sendOut } = await import("@utopia/import/notionBridge");

const w = (s: string, v?: Record<string, unknown>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v?.[k]));
const text = (s: string) => [{ type: "text", text: { content: s, link: null }, plain_text: s, href: null }];
const books = { databases: [{ database: { object: "database", id: "d1", title: text("Books"), properties: { Name: { id: "t", name: "Name", type: "title", title: {} } } }, rows: [] }], pages: [] };

beforeEach(() => { localStorage.clear(); answer = { type: "success", params: { code: "c0de" } }; });
afterEach(() => vi.unstubAllGlobals());

describe("installing what was read from Notion", () => {
  it("without Notes, each database becomes an app named after it", () => {
    const tell = vi.fn();
    expect(install(books as never, tell)).toBe(1);
    expect(library.all().map((a) => a.name)).toContain("Books");
    expect(tell).toHaveBeenCalledTimes(1);
  });
  it("with Notes, a page becomes a note ahead of the person's own", () => {
    library.install(parsePackage(JSON.parse(readFileSync("apps/notes.utopia.json", "utf8"))));
    library.save("notes", { pages: [{ id: "mine" }] });
    const page = { id: "p9", properties: { title: { type: "title", title: text("Trip") } } };
    expect(install({ databases: [], pages: [page] } as never, () => undefined)).toBe(1);
    expect(library.data("notes")!.pages).toMatchObject([{ id: "p9", title: "Trip" }, { id: "mine" }]);
  });
});

describe("Notion's pages without Notes", () => {
  const pages = (id: string, title: string) => ({ databases: [], pages: [{ id, properties: { title: { type: "title", title: text(title) } } }] }) as never;
  const titles = () => library.all().filter((a) => a.utopia.id.startsWith("notion-pages")).map((a) => JSON.stringify(a.messages).match(/Trip|Budget/)?.[0]).sort();
  it("a second import of other pages stands beside the first; the same pages again replace their own app", () => {
    install(pages("a1", "Trip"), () => undefined);
    install(pages("b2", "Budget"), () => undefined);
    expect(titles()).toEqual(["Budget", "Trip"]);
    install(pages("b2", "Budget"), () => undefined);
    install(pages("a1", "Trip"), () => undefined);
    expect(titles()).toEqual(["Budget", "Trip"]);
  });
});

describe("Sign in with Notion", () => {
  const reply = (body: object) => { const f = vi.fn(async (_url: string, _init: RequestInit) => ({ json: async () => body })); vi.stubGlobal("fetch", f); return f; };
  it("trades the code with the person's own client and returns the token", async () => {
    const f = reply({ access_token: "tok" });
    await expect(oauthToken({ user: "id", token: "sec" }, w)).resolves.toBe("tok");
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.notion.com/v1/oauth/token");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${btoa("id:sec")}`);
    expect(JSON.parse(String(init.body))).toMatchObject({ grant_type: "authorization_code", code: "c0de" });
  });
  it("closed before finishing: says cancelled and sends nothing", async () => {
    const f = reply({});
    answer = { type: "cancel", params: {} };
    await expect(oauthToken({ user: "id" }, w)).rejects.toThrow("Notion sign-in was cancelled");
    expect(f).not.toHaveBeenCalled();
  });
  it("refused by Notion: says failed, with the reason when there is one", async () => {
    reply({ error_description: "bad secret" });
    await expect(oauthToken({ user: "id" }, w)).rejects.toThrow("Notion sign-in failed: bad secret");
    reply({});
    await expect(oauthToken({ user: "id" }, w)).rejects.toThrow(/^Notion sign-in failed$/);
  });
});

describe("sending an app out to Notion", () => {
  const notes = () => parsePackage(JSON.parse(readFileSync("apps/notes.utopia.json", "utf8")));
  const parent = { id: "parent", kind: "page" as const, title: "Home" };
  /** A Notion that numbers what it makes, and can refuse one POST. */
  const fake = (refuse = 0) => {
    const made: string[] = [];
    let posts = 0;
    const api = new NotionApi("t", { gap: 0, fetch: async (_url, init) => {
      const bad = init.method === "POST" && ++posts === refuse, id = `n${posts}`;
      if (!bad && init.method === "POST") made.push(id);
      return { status: bad ? 400 : 200, headers: { get: () => null }, json: async () => (bad ? { message: "no room" } : { id, url: `https://notion.so/${id}`, results: [] }) };
    } });
    return { api, made };
  };
  const save = (children: object[]) => { library.install(notes()); library.save("notes", { pages: [{ id: "p1", title: "One", children: children as never }] }); };

  it("a retry after a failure still names the new page and gives its address", async () => {
    save([]);
    const { api } = fake(2); // the root page is made, the page after it is refused
    await expect(sendOut(api, notes(), parent, w)).rejects.toThrow("no room");
    const done = await sendOut(api, notes(), parent, w);
    expect(done.links[0]).toMatchObject({ id: "n1", kind: "page", title: notes().name, url: "https://www.notion.so/n1" });
  });
  it("makes new pages, links them and says done", async () => {
    save([]);
    const { api } = fake();
    const r = await sendOut(api, notes(), parent, w);
    expect(r.links.map((l) => l.url)).toEqual(["https://notion.so/n1", "https://notion.so/n2"]);
    expect(r.info).toBe("Done: new pages made in Notion");
  });
  it("says what was left out", async () => {
    save([{ object: "block", id: "b", type: "synced_block", synced_block: {} }]);
    expect((await sendOut(fake().api, notes(), parent, w)).info).toBe("Done. Left out: synced_block block (Notion can't create it through the API)");
  });
  it("a retry under another ticked page starts there, not under the page of the failed try", async () => {
    save([]);
    await expect(sendOut(fake(2).api, notes(), parent, w)).rejects.toThrow("no room");
    const again = fake();
    await sendOut(again.api, notes(), { ...parent, id: "other" }, w);
    expect(again.made).toHaveLength(2); // a new root under the new page, and the page under it
  });
  it("after a failure, trying again makes only what is missing, then forgets the progress", async () => {
    save([]);
    await expect(sendOut(fake(2).api, notes(), parent, w)).rejects.toThrow("no room");
    const again = fake();
    await sendOut(again.api, notes(), parent, w);
    expect(again.made).toHaveLength(1); // the page only: the root was made the first time
    expect(localStorage.getItem("utopia:notionExport:notes")).toBeNull();
  });
});
