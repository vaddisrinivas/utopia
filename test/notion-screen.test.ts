// @vitest-environment jsdom
// Settings › Notion: its buttons load Notion's code when tapped (it isn't in what a visit downloads to start), and do what they say from the first tap.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn() }, usePathname: () => "/", useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true }), Stack: { Screen: () => null } }));
const loaded: string[] = [];
vi.doMock("@utopia/blocks/notionApi", async (real) => (loaded.push("api"), await real()));
vi.doMock("@utopia/import/notionBridge", async (real) => (loaded.push("bridge"), await real()));
const sent: string[] = [];
vi.doMock("@utopia/sync/files", async (real) => ({ ...(await real<object>()), sendFile: async (name: string) => void sent.push(name) }));
const { library } = await import("@utopia/device/device");
const { parsePackage } = await import("@utopia/runtime/package");
const { SYSTEM } = await import("../src/shell/sys/registry");

const ID = "0123456789abcdef0123456789abcdef", title = (s: string) => ({ title: { type: "title", title: [{ type: "text", text: { content: s, link: null }, plain_text: s, href: null }] } });
const page = { object: "page", id: "01234567-89ab-cdef-0123-456789abcdef", properties: title("Trip"), url: "https://notion.so/trip" };
/** Notion, as far as these buttons ask it: who am I, what is there, one page without content, and a new page for each POST. */
const asked: string[] = [];
const notion = async (url: string, init: { method?: string }) => {
  const path = new URL(url).pathname.replace("/v1", ""), post = init.method === "POST" && path === "/pages";
  asked.push(`${init.method} ${path}`);
  const missing = path.startsWith("/databases/");
  const body = missing ? { message: "no such database" } : path === "/search" ? { results: [page] } : post ? { id: `new${asked.length}`, url: "https://notion.so/new" } : path === `/pages/${page.id}` ? page : { results: [] };
  return { status: missing ? 404 : 200, headers: { get: () => null }, json: async () => body };
};
const tap = (op: string, a: object = {}) => (SYSTEM.notion.ops![op] as (a: object, p: object) => unknown)(a, {});
const shows = () => SYSTEM.notion.state!({}) as unknown as { err: { text: string }[]; info: { text: string }[]; found: { id: string; name: string }[]; links: { text: string }[]; busy: unknown[] };

beforeEach(() => { localStorage.clear(); asked.length = sent.length = 0; vi.stubGlobal("fetch", notion); });
afterEach(async () => { await tap("forget"); vi.unstubAllGlobals(); });

it("loads nothing of Notion until a button is tapped, then answers that first tap", async () => {
  expect(loaded).toEqual([]);
  await tap("link", { text: "not a link" });
  expect(loaded).toEqual(["api"]);
  expect(shows().err[0]!.text).toBe("That doesn't look like a Notion link");
  await tap("link", { text: `https://www.notion.so/Trip-${ID}` });
  expect(shows().err[0]!.text).toContain("Public Notion pages can't be fetched without signing in");
  expect(asked).toEqual([]);
});

it("connects with a token, lists the pages, brings a ticked one in and sends an app out", async () => {
  await tap("token", { token: "secret" });
  expect(shows()).toMatchObject({ err: [], busy: [], found: [{ id: page.id, name: "▤ Trip" }] });
  await tap("pick", { id: page.id });
  await tap("importPicked");
  expect(shows().err).toEqual([]);
  expect(library.all().filter((a) => JSON.stringify(a.messages).includes("Trip"))).toHaveLength(1);

  library.install(parsePackage(JSON.parse(readFileSync("apps/notes.utopia.json", "utf8"))));
  library.save("notes", { pages: [{ id: "p1", title: "One", children: [] as never }] });
  await tap("app", { id: "notes" });
  await tap("json");
  expect([shows().err, sent]).toEqual([[], ["notes.notion.json"]]);
  await tap("pick", { id: page.id });
  await tap("toNotion");
  expect(shows()).toMatchObject({ err: [], info: [{ text: "Done: new pages made in Notion" }] });
  expect(shows().links).toHaveLength(2);
}, 20_000);

it("a part that can't be loaded is told in the person's language, not in the browser's English", async () => {
  vi.doMock("@utopia/blocks/notionApi", () => { throw new TypeError("Failed to fetch dynamically imported module: https://apps.test/_expo/notionApi.js"); });
  vi.resetModules();
  const { SYSTEM: fresh } = await import("../src/shell/sys/registry"), { setLang } = await import("../src/shell/strings"), { loadWords } = await import("../src/shell/strings/tables"), { w } = await import("../src/shell/strings/localize");
  await loadWords("de"); setLang("de");
  try {
    await (fresh.notion.ops!.link as (a: object, p: object) => unknown)({ text: "x" }, {});
    expect((fresh.notion.state!({}) as unknown as { err: { text: string }[] }).err[0]!.text).toBe(w("Can't connect. Check your internet connection and try again. Nothing was lost."));
    expect(w("Can't connect. Check your internet connection and try again. Nothing was lost.")).toContain("Internet");
  } finally { setLang(null); }
});
