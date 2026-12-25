// @vitest-environment jsdom
// Examples (WALK-sample): none of them leaves the device or sets anything off. One row per way out; your own row is the control.
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canDismiss: () => false } }));
const sent: string[] = [];
vi.mock("@utopia/runtime/connectors", async (orig) => ({ ...(await orig<object>()), myRelay: () => "https://relay.example" }));
vi.mock("@utopia/sync/files", async (orig) => ({ ...(await orig<object>()), sendFile: async (_name: string, text: string) => (sent.push(text), true) }));
vi.mock("@utopia/device/device", async (orig) => ({ ...(await orig<object>()), linkFor: (_pkg: unknown, data?: unknown) => JSON.stringify(data) }));
const { SYSTEM } = await import("../src/shell/sys");
const { library } = await import("@utopia/device/device");
const { parsePackage } = await import("@utopia/runtime/package");
const { withSample } = await import("@utopia/runtime/demoData");
const { indexApp } = await import("@utopia/runtime/search");
const { shown } = await import("@utopia/ai/agent");
const { outJson } = await import("@utopia/import/notionBridge");
const { setFormat } = await import("@utopia/sync/publish");
const { runFlows } = await import("@utopia/runner/flows");
await import("../src/shell/sys/library");
const { scope } = await import("../src/shell/capabilities");

const habits = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const log = parsePackage({ spec: "2", name: "Log", description: "", utopia: { id: "log" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { lines: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
/** Habits with its list described, which is what a Notion export reads. */
const typed = { ...habits, utopia: { ...habits.utopia, data: { schema: { type: "object", properties: { habits: { type: "array", items: { type: "object", properties: { name: { type: "string" } } } } } } } } };
const mine = { id: "own", name: "Own habit", done: false, streak: 0 };
type Rows = { name?: string; text?: string }[];
const examples = () => (withSample(habits, undefined).habits as Rows).map((r) => r.name!);
const all = () => ({ ...withSample(habits, undefined), habits: [...(withSample(habits, undefined).habits as object[]), mine] });

const OUT: [string, () => Promise<string>][] = [
  ["search and phone search (one index)", async () => JSON.stringify(indexApp(habits))],
  ["the assistant's read", async () => JSON.stringify(shown("habits"))],
  ["a published list", async () => {
    const bodies: string[] = [];
    vi.stubGlobal("fetch", async (_u: string, o?: { body?: unknown }) => (bodies.push(String(o?.body ?? "")), new Response("{}")));
    await setFormat("habits", "habits", "json", true);
    return bodies.join("");
  }],
  ["a link or QR with data", async () => String(await scope(["library.qr"], true).run("library.qr", { id: "habits", data: true }))],
  ["a CSV export", async () => (await SYSTEM.appsettings.run!("library.export", { id: "habits", list: "habits" }, { id: "habits" }), sent.join(""))],
  ["a Notion export", async () => JSON.stringify(outJson(typed as never))],
  ["a workflow it sets off", async () => {
    library.save("workflows", { flows: [{ id: "r", name: "r", on: "habits/habits", then: "log/lines", item: { text: "{name}" } }] } as never);
    runFlows("habits", { habits: [] }, all() as never);
    await new Promise((r) => setTimeout(r, 50));
    return JSON.stringify(library.data("log") ?? {});
  }],
];

beforeEach(() => {
  localStorage.clear();
  sent.length = 0;
  library.install(habits);
  library.install(log);
  library.grant("habits");
  library.grant("log");
  for (const id of ["habits", "log"]) localStorage.setItem(`utopia:flows:${id}`, "true");
  library.save("habits", all() as never);
});

it.each(OUT)("%s carries your row and no example", async (_, out) => {
  const got = await out();
  expect(got).toContain("Own habit");
  for (const name of examples()) expect(got).not.toContain(name);
});
