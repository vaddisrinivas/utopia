// An entry is stored by the tap that adds it: a buzz that comes late (a busy phone) does not hold the save back.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { AppRuntime, type RuntimeHost } from "@utopia/runtime/runtime";

const chart = parsePackage(JSON.parse(readFileSync("apps/reward-chart.utopia.json", "utf8")));
const many = Array.from({ length: 20_000 }, (_, i) => ({ id: `s${i}`, at: new Date(0).toISOString(), goal: `Goal ${i}`, kid: "Asha", stars: 1, note: "n".repeat(100), photo: "" }));

it("a new entry in a large app is stored while the buzz after it is still on its way", async () => {
  let stored: string | undefined;
  const host: RuntimeHost = { save: (d) => void (stored = JSON.stringify(d)), native: () => new Promise(() => undefined), toast: () => undefined };
  const rt = new AppRuntime(chart, { stars: many }, host);
  rt.write("/draft/goal", "Made the bed");
  const t0 = performance.now();
  const done = rt.onAction({ version: "1.0", action: { name: "save", surfaceId: "home", sourceComponentId: "b", timestamp: "", context: {} } } as never);
  await Promise.race([done, new Promise((ok) => setTimeout(ok, 500))]);
  console.log(`tap to stored, 20,000 rows: ${Math.round(performance.now() - t0)} ms`);
  expect(JSON.parse(stored!).stars[0]).toMatchObject({ goal: "Made the bed" });
  expect((await done).status).toBe("ok");
});

it("a buzz that fails is written down and the entry is kept", async () => {
  const noted: string[] = [];
  let stored = "";
  const rt = new AppRuntime(chart, undefined, { save: (d) => void (stored = JSON.stringify(d)), native: () => Promise.reject(new Error("no motor")), failed: (_, m) => noted.push(m), toast: () => undefined });
  rt.write("/draft/goal", "Fed the cat");
  expect(await rt.call("save")).toMatchObject({ status: "ok" });
  await new Promise((ok) => setTimeout(ok, 0));
  expect(stored).toContain("Fed the cat");
  expect(noted).toEqual(["no motor"]);
});

it.each([["the camera", { native: "scan", into: "/seen" }], ["AI", { ask: "name it", into: "/seen" }]])("a second tap while %s is still busy adds no second row", async (_, wait) => {
  const pkg = ({ name: "T", description: "", utopia: { v: 1, id: "t", actions: { add: [wait, { add: "/rows", item: { name: { "@path": "/seen" } } }] } }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "utopia", components: [{ id: "root", component: "Text", text: "x" }] } }, { version: "1.0", updateDataModel: { surfaceId: "home", value: { rows: [], seen: "" } } }] } as never) as ReturnType<typeof parsePackage>;
  let ok!: (v: string) => void, calls = 0;
  const later = () => (calls++, new Promise<string>((r) => (ok = r)));
  const rt = new AppRuntime(pkg, undefined, { native: later, ask: later, toast: () => undefined });
  const one = rt.call("add"), two = rt.call("add");
  expect((await two).status).toBe("cancelled");
  ok("milk");
  await one;
  expect(rt.data.rows).toHaveLength(1);
  const again = rt.call("add");
  ok("eggs");
  await again;
  expect([rt.data.rows, calls]).toEqual([expect.objectContaining({ length: 2 }), 2]);
});

it("a write from an app's own page that the device refuses is not answered as done", () => {
  const rt = new AppRuntime(chart, undefined, { save: () => false, toast: () => undefined });
  expect(() => rt.write("/draft/goal", "x")).toThrow("refused");
});

it("an entry with a reminder is stored while the phone still asks whether reminders are allowed", async () => {
  const pkg = ({ name: "T", description: "", utopia: { v: 1, id: "t", actions: { add: [{ add: "/rows", item: { name: "Pills" } }, { native: "notify", args: { title: "Pills" } }, { set: "/ui/done", value: "yes" }] } }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "utopia", dataModel: { rows: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] }) as never;
  let stored = "", yes!: () => void;
  const rt = new AppRuntime(pkg, undefined, { save: (d) => void (stored = JSON.stringify(d)), native: () => new Promise((r) => (yes = () => r(undefined))), toast: () => undefined });
  const done = rt.call("add");
  await new Promise((r) => setTimeout(r, 0));
  expect(stored).not.toContain("Pills"); // an answer that comes at once: one save, at the end
  await new Promise((r) => setTimeout(r, 700));
  expect(stored).toContain("Pills");
  yes();
  expect((await done).status).toBe("ok");
  expect(rt.data.rows).toHaveLength(1);
});
