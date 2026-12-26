// A-M7: two builds that ship different copies of one starter (an older tab beside a new one, or two synced devices on different versions) must not keep installing theirs over the other's.
// Runs the start-up loop as src/app/_layout.tsx has it, over what loadStarters gives.
import { beforeEach, expect, it, vi } from "vitest";
import { disk, fresh } from "./dataloss/env";
import { CATALOG_ID, type UtopiaPackage } from "@utopia/runtime/package";
import { rev } from "@utopia/spec/sign";
import { parseV1 } from "./support/v1";

const copy = (id: string, text: string) => parseV1({ name: id, description: "t", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { n: 0 }, components: [{ id: "root", component: "Text", text }] } }] });
let ships: UtopiaPackage[] = [], starts = 0;
vi.doMock("@utopia/runtime/starters", async (orig) => ({ ...(await orig<object>()), get STARTERS() { return ships; } }));
const released: Record<string, string[]> = {}; // shippedBefore.json: what earlier releases shipped
vi.doMock("../packages/runtime/shippedBefore.json", () => ({ default: released }));
const { library } = await import("@utopia/device/device");
library.syncSoon = (() => undefined) as never;
/** The app starts, in a build that ships `apps`. */
async function start(...apps: UtopiaPackage[]) {
  ships = apps;
  const { loadStarters } = (await import(/* @vite-ignore */ `../packages/runtime/startersLoad.ts?start=${++starts}`)) as typeof import("@utopia/runtime/startersLoad"); // its memory is new, as after a restart
  const first = !disk.store.get("utopia:apps");
  for (const p of await loadStarters()) { const have = library.get(p.utopia.id); if (first || (have && rev(have) !== rev(p) && !library.signer(p.utopia.id))) library.install(p); }
  await new Promise((r) => setTimeout(r, 5));
}
const older = copy("habits", "one"), newer = copy("habits", "two");
const has = () => (JSON.stringify(library.get("habits")).includes('"two"') ? "newer" : "older");
beforeEach(() => { delete released.habits; fresh(); });

it("an older build opened after a newer one on the same storage leaves the newer copy", async () => {
  await start(older);
  await start(newer);
  expect(has()).toBe("newer"); // an update still arrives
  for (const p of [older, newer, older]) { await start(p); expect(has()).toBe("newer"); }
});
it("a newer copy that came by sync stays when the older build starts again", async () => {
  await start(older);
  library.install(newer); // what a sync round does
  await start(older);
  expect(has()).toBe("newer");
});
const numbered = (text: string, n: number) => { const p = copy("habits", text); return { ...p, utopia: { ...p.utopia, dataVersion: n } } as UtopiaPackage; };
it("a copy with a lower data number that came from another device goes at the next start, every time; one with a higher number stays, also in a build that never brought its own", async () => {
  const [low, high] = [numbered("one", 2), numbered("two", 3)];
  await start(high);
  library.save("habits", { n: 1, $version: 3 }); // opened: the data is in the newer form
  for (let i = 0; i < 3; i++) { library.install(low); expect(has()).toBe("older"); await start(high); expect(has()).toBe("newer"); }
  await start(low); // never brought here
  expect(has()).toBe("newer");
  library.install({ ...high, name: "Mine" } as UtopiaPackage); // the person's own change, same number
  await start(high);
  expect(library.get("habits")!.name).toBe("Mine");
});
it("an unreadable note of what was shipped counts as none: the shipped copy is taken once", async () => {
  released.habits = [rev(older)]; // without the note, only this tells an unedited copy from the person's own
  await start(older);
  disk.store.set("utopia:shipped", "{");
  await start(newer);
  expect(has()).toBe("newer");
});
it("with an unreadable note, a copy the person edited stays", async () => {
  released.habits = [rev(older)];
  await start(older);
  library.install({ ...older, name: "Mine" });
  disk.store.set("utopia:shipped", "{");
  await start(newer);
  expect(library.get("habits")!.name).toBe("Mine");
});
it("a copy pinned to its publisher and an app you removed are left alone", async () => {
  library.install(copy("other", "x"));
  await start(newer);
  expect(library.get("habits")).toBeFalsy();
  library.install(older);
  disk.store.set("utopia:signer:habits", "dd515de7");
  await start(newer);
  expect(has()).toBe("older");
});

const said = () => library.inbox().filter((n) => n.title.startsWith("Some starter apps"));
const [notes, card, food] = ["notes", "business-card", "food"].map((id) => copy(id, id)) as [UtopiaPackage, UtopiaPackage, UtopiaPackage];
it("a profile whose first visit stopped at a signed starter hears once which ones never came; none is installed for it", async () => {
  library.install(notes); library.install(card);
  disk.store.set("utopia:signer:business-card", "dd515de7");
  await start(notes, card, food);
  expect(said().map((n) => n.body.split(".")[0])).toEqual(["food"]);
  expect(library.get("food")).toBeFalsy();
  library.clearInbox();
  await start(notes, card, food);
  expect(said()).toEqual([]);
});
it("says nothing on a first run, without that signed starter, or for an app in Recently removed", async () => {
  await start(notes, card, food);
  library.remove("food");
  await start(notes, card, food);
  expect(said()).toEqual([]);
  fresh();
  library.install(notes);
  await start(notes, card, food);
  expect(said()).toEqual([]);
  fresh();
  for (const p of [notes, card, food]) library.install(p);
  disk.store.set("utopia:signer:business-card", "dd515de7");
  library.remove("food");
  await start(notes, card, food);
  expect(said()).toEqual([]);
});
