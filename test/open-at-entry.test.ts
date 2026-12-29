// @vitest-environment jsdom
// What names one entry opens the app at that entry: a search result, a "Coming up" line on Home, a reminder in the Inbox. Each is a tap on Utopia's own screen, run through its own actions.
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { initialData, parsePackage } from "@utopia/runtime/package";
import { openRow } from "@utopia/runtime/newForm";
import { setShutCheck } from "@utopia/runtime/shut";
import { AppRuntime } from "@utopia/runtime/runtime";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
const router = { push: vi.fn(), replace: vi.fn(), canDismiss: () => false, setParams: vi.fn() };
vi.doMock("expo-router", () => ({ router }));
vi.doMock("@utopia/runtime/bundled", async (o) => ({ ...(await o<object>()), catalog: async () => [] }));
const { SYSTEM } = await import("../src/shell/sys");
const { library } = await import("@utopia/device/device");

const myDay = parsePackage(JSON.parse(readFileSync("apps/my-day.utopia.json", "utf8")));
const task = { id: "a1b2c3d4e5f60718", title: "Call the bank", date: new Date().toLocaleDateString("en-CA"), done: false };
beforeEach(() => { localStorage.clear(); router.push.mockClear(); library.install(myDay); library.grant("my-day"); library.save("my-day", { ...initialData(myDay), tasks: [{ ...task, id: "0f0f0f0f0f0f0f0f", title: "Water plants", date: "" }, task] } as never); });

/** Runs the action a screen's button names, as its tap does. */
const tap = (id: string, name: string, event: object) => {
  const rt = new AppRuntime(parsePackage(SYSTEM[id].app, true), undefined, { save: () => undefined, sys: () => SYSTEM[id].mount!({}), native: async (n: string, a: unknown) => SYSTEM[id].run!(n.slice(4), a as never, {}) } as never);
  return rt.run(rt.pkg.utopia.actions![name] as never, event as never);
};
/** The screen and form the app is on once it opened where the last push leads. */
const opened = async () => {
  const { pathname, params } = router.push.mock.lastCall![0] as { pathname: string; params: { id: string; entry: string } };
  expect([pathname, params.id]).toEqual(["/app/[id]", "my-day"]);
  const rt = new AppRuntime(myDay, structuredClone(library.data("my-day")!)), to = openRow(rt.pkg, rt.data, params.entry, []);
  if (to) await rt.run(to.ops as never, to.event);
  return { screen: rt.stack.at(-1), title: (rt.data.draft as { title?: string } | undefined)?.title };
};

it("a search result", async () => {
  await SYSTEM.find.warm?.();
  await SYSTEM.find.run!("find.type", { q: "call the b" }, {});
  const rows = (SYSTEM.find.state!({}) as { rows: { i: number; title: string }[] }).rows;
  await tap("find", "pick", { i: rows.find((r) => r.title === task.title)!.i });
  expect(await opened()).toEqual({ screen: "task", title: task.title });
});
it("a search result that is only a stored time says this device's day and time, without the end of the stored text", async () => {
  const habits = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))), at = new Date(2026, 11, 28, 14, 20, 5, 447);
  library.install(habits); library.grant("habits"); library.save("habits", { ...initialData(habits), log: [{ id: "l1", at: at.toISOString(), kind: "done" }] } as never);
  onTestFinished(() => void library.remove("habits"));
  await SYSTEM.find.warm?.();
  await SYSTEM.find.run!("find.type", { q: at.toISOString().slice(0, 16) }, {});
  const titles = (SYSTEM.find.state!({}) as { rows: { title: string }[] }).rows.map((r) => r.title);
  expect(titles).toContain("2026-12-28 14:20");
  expect(titles.join()).not.toContain(".447Z");
});
it("a line of Coming up on Home", async () => {
  const { soon } = SYSTEM.start.mount!({}).feed as unknown as { soon: { id: string; text: string; entry?: string }[] };
  const line = soon.find((x) => x.text === task.title)!, button = JSON.stringify(SYSTEM.start.app).match(/\{"id":"soonBtn".*?"context":(\{.*?\}\})\}/)![1];
  await tap("start", "open", Object.fromEntries(Object.entries(JSON.parse(button) as Record<string, { "@path": string }>).map(([k, v]) => [k, line[v["@path"] as "id"]])));
  expect(await opened()).toEqual({ screen: "task", title: task.title });
});
it("a reminder in the Inbox; a note about the app as a whole just opens it", async () => {
  library.note({ app: "my-day", title: "The week in numbers", body: "" });
  library.note({ app: "my-day", title: task.title, body: "", key: `my-day/task-${task.id}`, src: { kind: "reminder", id: `task-${task.id}`, due: Date.now() } });
  const notes = (SYSTEM.inbox.state!({}) as { notes: { title: string; open: { app: string; entry: string }[] }[] }).notes, about = (t: string) => notes.find((n) => n.title === t)!.open[0];
  await tap("inbox", "open", about(task.title));
  expect(await opened()).toEqual({ screen: "task", title: task.title });
  await tap("inbox", "open", about("The week in numbers"));
  expect(router.push).toHaveBeenLastCalledWith({ pathname: "/app/[id]", params: { id: "my-day" } });
});
it("an app that locks while the Inbox or a search is open: its entries' words go from both", async () => {
  onTestFinished(() => setShutCheck(() => false, () => false));
  localStorage.setItem("utopia:reminders", JSON.stringify([{ app: "my-day", id: `task-${task.id}`, title: task.title, body: "", start: Date.now() + 36e5, at: Date.now() + 36e5, v: "1" }]));
  await SYSTEM.inbox.warm!({}); await SYSTEM.find.warm!({});
  SYSTEM.find.reset!({}); await SYSTEM.find.run!("find.type", { q: "bank" }, {});
  const see = () => [SYSTEM.inbox.state!({}), SYSTEM.find.state!({})].map((s) => JSON.stringify(s).includes(task.title));
  expect(see()).toEqual([true, true]);
  setShutCheck((id) => id === "my-day", (id) => id === "my-day");
  expect(see()).toEqual([false, false]);
});
