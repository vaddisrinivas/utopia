// @vitest-environment jsdom
// The first promise of ADR 0172: a managed workspace's apps never enter the person's own backups, sync or folder.
import { beforeEach, expect, it, vi } from "vitest";
import { keygen, sign } from "@utopia/spec/sign";
import { library } from "@utopia/device/device";
import { backupText, makeBackup, parseBackup, restoreBackup } from "@utopia/device/backup";
import { takeRules } from "@utopia/net/manage";
import { workspaces } from "@utopia/runtime/perms";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

const pkg = (id: string) => ({ name: id, description: "", utopia: { v: 1, id, lists: { rows: { title: "text" } } }, messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel: { rows: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] }) as never;
const add = (id: string) => { library.install(pkg(id)); library.grant(id); library.save(id, { rows: [{ id: "a", title: `row of ${id}` }] }); };
beforeEach(() => {
  localStorage.clear();
  const owner = keygen();
  add("diary"); add("till");
  localStorage.setItem("utopia:pinned", '["till","diary"]');
  localStorage.setItem("utopia:folders", '[{"id":"f","name":"Mine","apps":["diary","till"]}]');
  workspaces.set({ id: "shop", owner: "o", groups: {}, people: {}, devices: {}, apps: ["till"] } as never);
  expect(takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: ["till"], by: "Asha", to: "me", n: 1, group: "g", name: "Staff", limits: { scope: "workspace" as const } }, owner.secret), owner.key, "me")).toBe("");
});

it("a backup holds nothing of it", () => {
  expect(backupText()).not.toMatch(/till|shop/);
  expect(Object.keys(makeBackup().apps)).toEqual(["diary"]);
});
it("restoring a backup in place of everything leaves it alone", () => {
  const b = parseBackup(backupText());
  library.save("diary", { rows: [] });
  restoreBackup(b, "replace");
  expect((library.data("diary") as { rows: { title: string }[] }).rows[0].title).toBe("row of diary");
  expect((library.data("till") as { rows: { title: string }[] } | null)?.rows[0].title).toBe("row of till");
  expect(library.granted("till")).toBe(true);
});
it("what goes to the person's own devices and folder holds nothing of it", () => {
  const goes = JSON.stringify(library.nearWire()); // the store every way of one's own sync sends (device.ts: crdtStore)
  expect(goes).toContain("row of diary");
  expect(goes).not.toMatch(/till|shop/);
});
it("a watch carries none of it, so an erase of the workspace has nothing to take back there; the person's own apps go on", async () => {
  const watch = (id: string) => { const p = pkg(id) as unknown as { utopia: object }; library.install({ ...p, utopia: { ...p.utopia, targets: { devices: ["watch"] } } } as never); };
  watch("diary"); watch("till");
  const { carried } = await import("@utopia/device/watchPost");
  expect(carried().map((a) => a.utopia.id)).toEqual(["diary"]);
});
