// Real-person journeys: scenarios are data (scenarios.json), run by one runner. Known failures sit in known-red.json and may only shrink.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseV1 as parsePackage } from "../support/v1";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "https://u.test" } });
const { fromAny, library, linkFor, receive } = await import("@utopia/device/device");
const { startData } = await import("@utopia/runtime/demoData");
const { lint } = await import("@utopia/runtime/package");
const { UserError } = await import("@utopia/util/say");

type Sc = { id: string; via: "file" | "paste" | "link"; expect: "install" | "refuse"; pad?: number; text?: string; rows?: number; seed?: "marked" | "unmarked" | "legacy"; url?: string; net?: "ok" | "block" | "html" | "404"; wrap?: string; raw?: string; cause?: string; next?: string };
const scenarios: Sc[] = JSON.parse(readFileSync("test/journeys/scenarios.json", "utf8"));
const red: Record<string, string> = JSON.parse(readFileSync("test/journeys/known-red.json", "utf8"));
const base = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"));

/** The file a person would hold for this scenario, as text. */
const body = (s: Sc) => {
  const app = s.seed && s.seed !== "marked" ? { ...base, utopia: { ...base.utopia, data: { ...base.utopia.data, sample: undefined } } } : s.text ? { ...base, name: s.text, description: s.text } : base;
  const data: Record<string, unknown> = {};
  if (s.pad) data.pad = "x".repeat(s.pad);
  if (s.rows) data.items = Array.from({ length: s.rows }, (_, i) => ({ id: `r${i}`, name: `row ${i}` }));
  return JSON.stringify(Object.keys(data).length ? { pkg: app, data } : app);
};
/** What the person pastes or opens. */
const input = (s: Sc) => {
  if (s.raw) return s.raw;
  if (s.via === "link") return s.url!;
  const t = body(s);
  return s.wrap ? s.wrap.replace("{link}", linkFor(parsePackage(base))) : t;
};
const fakeFetch = (s: Sc) => async () => {
  if (s.net === "block") throw new TypeError("Failed to fetch");
  if (s.net === "404") return new Response("", { status: 404 });
  return new Response(s.net === "html" ? "<!doctype html><title>x</title>" : body(s));
};
const run = async (s: Sc) => {
  vi.stubGlobal("fetch", fakeFetch(s));
  const shared = await fromAny(input(s));
  const id = receive(shared, { data: "add" });
  expect(library.get(id), "installed app keeps every author field").toEqual(shared.pkg);
  if (s.rows) expect((library.data(id) as { items?: unknown[] } | undefined)?.items ?? [], "no row lost").toHaveLength(s.rows);
  if (s.seed) { // ADR 0077 + NOEMPTY1: a list `sample` names opens with its seed rows, tagged demo (so "start fresh" can drop them); any other list is real content, kept with its rows, and lint says so. A legacy app without the field is the unmarked case.
    const start = startData(shared.pkg).habits as { $demo?: boolean }[], rows = start.filter((r) => !r.$demo).length, warned = lint(shared.pkg).some((m) => /kept as real content/.test(m));
    expect([rows > 0, warned], s.seed).toEqual(s.seed === "marked" ? [false, false] : [true, true]);
  }
  return shared;
};
/** Passes only when the scenario's whole expectation holds. */
const check = async (s: Sc) => {
  if (s.expect === "install") { await run(s); return; }
  const err = await run(s).then(() => null, (e: unknown) => e);
  expect(err, "should refuse").not.toBeNull();
  expect(err, "refusals are UserError templates").toBeInstanceOf(UserError);
  const t = (err as InstanceType<typeof UserError>).message;
  expect(t, "names the cause").toMatch(new RegExp(s.cause!, "i"));
  expect(t, "names the next step").toMatch(new RegExp(s.next!, "i"));
};

beforeEach(() => store.clear());
describe("journeys", () => {
  for (const s of scenarios) {
    it(s.id, async () => {
      const failed = await check(s).then(() => null, (e: unknown) => e);
      if (failed && !red[s.id]) throw failed; // an unlisted failure
      if (!failed && red[s.id]) throw new Error(`${s.id} now passes: remove it from known-red.json`);
    });
  }
  it("known-red lists only real scenarios", () => {
    expect(Object.keys(red).filter((k) => !scenarios.some((s) => s.id === k))).toEqual([]);
  });
});
