// @vitest-environment jsdom
// Attack on a refused save (lane ATTACK4), after 67b701978: the action has added the typed entry and emptied the form, waits (a place, the camera, AI), and the person starts on the next entry. Then the save is refused.
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
const { parsePackage } = await import("@utopia/runtime/package"), { AppRuntime } = await import("@utopia/runtime/runtime"), { answer } = await import("@utopia/runtime/bridge");
const ID = "group-expenses", full = () => { throw new Error("Too large"); };
/** "Lunch" is typed and saved by an action that waits last; `meanwhile` is what the person does during that wait. `refuse`: from when saves are refused. */
async function saved(meanwhile: (rt: InstanceType<typeof AppRuntime>) => void, refuse: "from the start" | "only the last") {
  const app = structuredClone(parsePackage(JSON.parse(readFileSync(`apps/${ID}.utopia.json`, "utf8")))) as any; let no = false, stored: any, go = () => undefined as void;
  app.utopia.actions.quick = [{ add: "/expenses", item: { id: "x9", what: { "@path": "/draft/what" }, amount: 7, payer: "me" } }, { set: "/draft/what", to: "" }, { native: "location" }];
  const rt = new AppRuntime(app, { members: [{ label: "Me", value: "me" }], expenses: [] } as never, { save: (d) => (no ? full() : void (stored = structuredClone(d))), toast: () => undefined, native: () => new Promise((r) => { go = r as never; }) });
  rt.write("/draft/what", "Lunch"); no = refuse === "from the start";
  const going = rt.onAction({ action: { name: "quick", context: {} } } as never);
  await vi.waitFor(() => expect((rt.data as any).expenses, "control: the entry is on screen during the wait").toHaveLength(1)); meanwhile(rt); no = true; go(); expect((await going).status, "control: refused").toBe("partial");
  no = false; rt.write("/draft/note", "later"); await vi.waitFor(() => expect(JSON.stringify(stored), "control: saves are taken again").toContain("later"));
  return { screen: JSON.stringify([(rt.data as any).draft, (rt.data as any).expenses]), stored: JSON.stringify([stored.draft, stored.expenses]) };
}
/** As a field does it: the model changes and the runtime keeps what was typed, telling the person when it can't (`write` is an embedded page's way in, and throws). */
const typeDinner = (rt: InstanceType<typeof AppRuntime>) => void rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: rt.current, path: "/draft/what", value: "Dinner" } });
it("control: nothing typed meanwhile, the entry's text is back in the form", async () => expect((await saved(() => undefined, "from the start")).stored).toContain("Lunch"));
for (const refuse of ["from the start", "only the last"] as const) it(`the next entry is started during the wait, saves are refused ${refuse}: the first entry's text is still somewhere, and so is the new one`, async () => {
  const s = await saved(typeDinner, refuse); process.stderr.write(`SAID ${refuse}: ${s.stored}\n`);
  expect.soft(s.stored).toContain("Dinner"); expect.soft(s.screen, "on screen").toContain("Lunch"); expect(s.stored, "in the store").toContain("Lunch");
});
// An embedded page saves through the bridge, which ends in `write()`: a refused save is answered to the page, and what it wrote stays for the next save.
for (const refuse of ["from the start", "only the last"] as const) it(`an embedded page writes the next entry during the wait, saves are refused ${refuse}: both texts are still there, and the page hears a refusal`, async () => {
  let reply: Promise<string | null> | undefined;
  const s = await saved((rt) => void (reply = answer(rt, { utopia: 1, id: 1, op: "set", path: "/draft/what", value: "Dinner" })), refuse);
  expect(JSON.parse((await reply)!)).toMatchObject(refuse === "from the start" ? { ok: false, error: "Too large" } : { ok: true });
  expect.soft(s.stored).toContain("Dinner"); expect.soft(s.screen, "on screen").toContain("Lunch"); expect(s.stored, "in the store").toContain("Lunch");
});
