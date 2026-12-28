// @vitest-environment jsdom
// An action adds the typed row, waits on the device, and its save is refused: whatever the order of its steps and the kind of refusal, both what was typed first and what was typed during the wait stay within reach (packages/runtime/takeback.ts).
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
const { parsePackage } = await import("@utopia/runtime/package"), { AppRuntime } = await import("@utopia/runtime/runtime");
const add = { add: "/expenses", item: { id: "x9", what: { "@path": "/draft/what" }, amount: 7, payer: "me" } }, wait = { native: "location" }, clear = { set: "/draft/what", to: "" };
const NO: Record<string, () => unknown> = { "storage is full": () => false, "the app was removed": () => "It is no longer on this device", "locked, too large, or only a reader": () => { throw new Error("It is locked"); } };
const STAYS = "What you entered is still on this screen, but it isn't stored.";
/** "Lunch" is typed and saved; `typed` goes into the form during the wait; then the save is refused, or (no `no`) the app is only read by then. */
async function saved(ops: unknown[], typed: string | undefined, no: (() => unknown) | undefined, fresh?: string) {
  const app = structuredClone(parsePackage(JSON.parse(readFileSync("apps/group-expenses.utopia.json", "utf8")))) as any, said: string[] = []; let off = false, stored: any, go = () => undefined as void;
  app.utopia.actions.quick = ops;
  if (fresh) app.messages.find((m: any) => m.createSurface?.dataModel?.draft).createSurface.dataModel.draft.what = fresh;
  const rt = new AppRuntime(app, { members: [{ label: "Me", value: "me" }], expenses: [] } as never, { save: (d) => (off && no ? no() : void (stored = structuredClone(d))), toast: (m) => void said.push(m), refuse: () => (off && !no ? "You can only read this" : undefined), native: () => new Promise((r) => { go = r as never; }) });
  rt.write("/draft/what", "Lunch");
  const going = rt.onAction({ action: { name: "quick", context: {} } } as never);
  await vi.waitFor(() => expect((rt.data as any).expenses).toHaveLength(1));
  if (typed) rt.write("/draft/what", typed);
  off = true; if (!no) rt.relink(); go(); expect((await going).status, "control: refused").toBe("partial"); off = false;
  const show = (d: any) => [d.draft.what, ...d.expenses.map((x: any) => x.what)], screen = show(rt.data);
  if (no) { rt.write("/draft/note", "later"); expect(show(stored), "the next save that is taken has the same, once").toEqual(screen); }
  return { screen, said };
}
describe.each([["empties the form after the wait", [add, wait, clear]], ["empties it before", [add, clear, wait]]])("it %s", (_, ops) => {
  it.each([...Object.entries(NO), ["only read by now", undefined] as const])("%s: the next entry typed meanwhile, and the first one as its row; said that it isn't stored", async (_n, no) => {
    const x = await saved(ops, "Dinner", no);
    expect(x.screen).toEqual(["Dinner", "Lunch"]); expect(x.said.at(-1)).toContain(STAYS);
  });
  it.each(Object.entries(NO))("%s, nothing typed meanwhile: back in the form, no row, nothing more said", async (_n, no) => {
    const x = await saved(ops, undefined, no);
    expect(x.screen).toEqual(["Lunch"]); expect(x.said.join()).not.toContain(STAYS);
  });
});
it.each(Object.entries(NO))("%s, the action puts the form back to a default that isn't empty: what replaced the text during the wait is still there", async (_n, no) => {
  const x = await saved([add, wait, { reset: "/draft/what" }], "Dinner", no, "Groceries");
  expect(x.screen).toEqual(["Dinner", "Lunch"]); expect(x.said.at(-1)).toContain(STAYS);
});
