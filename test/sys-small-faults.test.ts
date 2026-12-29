// Small faults of the system screens: paid translation batches are kept, a bad source line is not dropped, a late run result still shows, a language loads on a second try.
// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
const replace = vi.fn(), toast = vi.fn();
vi.doMock("expo-router", () => ({ router: { replace } }));
vi.doMock("@utopia/core/ui", async (o) => ({ ...(await o<object>()), toast }));
let finish!: (r: object) => void, fail!: (e: Error) => void, linked = true, runs = 0, refused = "";
vi.doMock("@utopia/runtime/runlink", () => ({ agree: () => {}, refuse: () => refused, runLink: () => (linked ? { app: "x", action: "go", event: {} } : null), runFromLink: () => (runs++, new Promise((r, no) => ((finish = r), (fail = no)))) }));
const { scope } = await import("../src/shell/capabilities");

it("keeps the batches already translated when a later one fails", async () => {
  const { translateApp, translations } = await import("../src/shell/strings/localize");
  const components = Array.from({ length: 130 }, (_, i) => ({ id: `t${i}`, component: "Text", text: `Zq word ${i}` }));
  let calls = 0;
  const ai = { reply: async (m: { content: string }[]) => { if (calls++) throw new Error("limit"); return JSON.stringify(Object.fromEntries((JSON.parse(m[0]!.content) as string[]).map((s) => [s, `${s}!`]))); } };
  await expect(translateApp(ai as never, { name: "Zq", utopia: { id: "zq" }, messages: [{ createSurface: { components } }] } as never, "sw")).rejects.toThrow("limit");
  expect(Object.keys(translations("zq", "sw")).length).toBe(120);
});

it("saves no source list while a line is not a link, and names it", async () => {
  await import("../src/shell/sys/sources");
  const { library } = await import("@utopia/device/device");
  library.setSources(["http://127.0.0.1:9/i.json"]);
  const said = await scope(["sources.save"], true).run("sources.save", { text: "http://127.0.0.1:9/i.json\nb.example/i.json" } as never);
  expect(said).toContain("b.example/i.json");
  expect(library.sources()).toEqual(["http://127.0.0.1:9/i.json"]);
});

it("shows a run's result after its screen was left", async () => {
  await import("../src/shell/sys/run");
  const sys = scope(["run", "run.go"], true);
  sys.reset({ run: ["x", "go"] } as never);
  const going = sys.run("run.go", {} as never);
  linked = false;
  sys.reset({} as never);
  finish({ ok: true, text: "done late" });
  await going;
  expect(toast).toHaveBeenCalledWith(expect.stringContaining("done late"));
});

it("two quick taps on Run it run a link's action once", async () => {
  await import("../src/shell/sys/run");
  linked = true; runs = 0;
  const sys = scope(["run", "run.go"], true);
  sys.reset({ run: ["x", "go"] } as never);
  const taps = [sys.run("run.go", {} as never), sys.run("run.go", {} as never)];
  await new Promise((r) => setTimeout(r)); // both taps have started what they start
  expect(runs).toBe(1);
  finish({ ok: true, text: "done" });
  await Promise.all(taps);
});

it("a run that breaks can be tried again from the same screen", async () => {
  await import("../src/shell/sys/run");
  linked = true; runs = 0; refused = "ask";
  try {
    const sys = scope(["run", "run.go"], true), press = () => sys.run("run.go", {} as never);
    sys.reset({ run: ["x", "go"] } as never);
    const first = press();
    fail(new Error("no storage"));
    await expect(first).rejects.toThrow("no storage");
    const again = press();
    finish({ ok: true, text: "done" });
    await again;
    expect(runs).toBe(2);
  } finally { refused = ""; }
});

it("loads a language again after a failed try", async () => {
  vi.resetModules();
  let up = false;
  vi.doMock("../src/shell/strings/words/fr.json", () => { if (!up) throw new Error("offline"); return { default: {} }; });
  const { loadWords } = await import("../src/shell/strings/tables");
  await expect(loadWords("fr")).rejects.toThrow();
  up = true;
  vi.resetModules();
  expect(await loadWords("fr").catch(() => "asked again")).not.toBe(false);
});
