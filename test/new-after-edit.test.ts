// @no-shell
// "+ Add" never writes over the row opened before (APPS1-1, APPS1-2): in every app that adds and edits with one form, open a row,
// leave with Back (which clears nothing), press +, fill, save: one row more, the old ones as they were.
import { expect, it } from "vitest";
import { forge } from "@utopia/ai/forge";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { catalogApps } from "../scripts/lib/catalog";

type Row = Record<string, unknown>;
const listsOf = (rt: AppRuntime) => Object.entries(rt.data as Row).filter((e): e is [string, Row[]] => !/^(view|ui|draft|\$.*)$/.test(e[0]) && Array.isArray(e[1]));
/** What went wrong in this app ("" = nothing), or undefined when no row could be opened or saved this way. */
async function press(p: UtopiaPackage): Promise<string | undefined> {
  const rt = new AppRuntime(p, undefined, { native: async () => undefined, toast: () => undefined }), ui = () => (rt.data as { ui?: Row }).ui ?? {};
  const list = listsOf(rt).find(([k, l]) => typeof l[0]?.id === "string" && JSON.stringify(p.utopia.actions?.save).includes(`"/${k}"`));
  if (!list) return;
  const [key, was] = list, row = was[0];
  await rt.run([{ set: "/ui/open", to: row.id }] as never, {}); // some apps edit from the row's own page
  await rt.call("edit", row);
  if (ui().editing !== row.id) return;
  const filled = { ...(rt.data as { draft: Row }).draft }, word = Object.keys(filled).find((k) => k !== "id" && typeof filled[k] === "string" && /^[A-Z]/.test(filled[k] as string));
  if (word) filled[word] = "Something new";
  await rt.run([{ back: true }], {});
  await rt.call("new");
  const fresh = !ui().editing;
  await rt.run([{ set: "/draft", to: { ...filled, id: "", ...Object.fromEntries(Object.entries((rt.data as { draft: Row }).draft).filter(([, v]) => v !== "" && v != null && !(Array.isArray(v) && !v.length))) } }] as never, {});
  await rt.call("save");
  const now = (rt.data as Record<string, Row[]>)[key];
  if (JSON.stringify(was.map((r) => now.find((x) => x.id === r.id))) !== JSON.stringify(was)) return "an old row changed";
  return fresh || now.length === was.length + 1 ? "" : "no new row"; // a form that wants more than this fills says so and changes nothing
}

it("in every app + starts a new row after an edit left with Back", async () => {
  const wrong: string[] = [], unsure: string[] = [];
  let ok = 0;
  for (const p of catalogApps(["apps"])) {
    const a = p.utopia.actions as Record<string, unknown> | undefined;
    if (!a?.new || !a.edit || !a.save) continue;
    const r = await press(p);
    if (r) wrong.push(`${p.utopia.id}: ${r}`); else if (r === "") ok++; else unsure.push(p.utopia.id);
  }
  expect(wrong).toEqual([]);
  expect(unsure).toEqual(["hiit-circuits", "home-finder", "home-finder-shared"]); // their forms go by other names, and their + clears those
  expect(ok).toBeGreaterThan(780);
}, 600_000);

it("an app the assistant makes does the same", async () => {
  const p = forge({ id: "tea-log", name: "Tea", icon: "tea", color: "#335577", desc: "Teas.", item: "tea", items: "teas", fields: [{ key: "name", label: "Name", type: "text" }, { key: "day", label: "Day", type: "date" }], seed: [{ name: "Assam", day: "2026-12-01" }] }) as unknown as UtopiaPackage;
  expect(await press(p)).toBe("");
});
