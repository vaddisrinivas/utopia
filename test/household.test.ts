// Household (id household-os), driven through its own actions: chores that rotate and earn points, rewards, the board,
// shopping, running-low stock, upkeep, the item form, and data saved by the earlier Household OS opening unchanged.
// All names, dates and amounts are made up.
import { compile } from "../scripts/lib/catalog";
import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { AppRuntime } from "@utopia/runtime/runtime";
import { lint, type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";

type Row = Record<string, unknown>;
const pkg = () => compile(JSON.parse(readFileSync("apps/household-os.utopia.json", "utf8")));
const before = () => JSON.parse(readFileSync("test/fixtures/household-os-before.json", "utf8")) as Row;
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = ymd(new Date());

function open(saved?: Row) {
  const toasts: string[] = [];
  const rt = new AppRuntime(parsePackage(pkg()), saved as never, { toast: (m) => toasts.push(m), native: async () => undefined });
  const act = (name: string, context: Row = {}) => rt.onAction({ action: { name, surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context } } as never);
  const set = (path: string, to: unknown) => rt.run([{ set: path, to } as never], {});
  const v = <T = unknown>(p: string) => p.split("/").filter(Boolean).reduce<unknown>((o, k) => (o as Row)?.[k], rt.data) as T;
  const row = (list: string, id: string) => (v<Row[]>(list) ?? []).find((r) => r.id === id) as Row;
  return { rt, toasts, act, set, v, row };
}

describe("Household", () => {
  it("passes the format check and the linter", () => {
    expect(check(parsePackage(pkg()))).toEqual([]);
    expect(lint(pkg())).toEqual([]);
  });

  it("opens with real sample data: a family, chores due, plans and a board", () => {
    const a = open();
    expect(a.v<Row[]>("members")).toHaveLength(4);
    expect(a.v<number>("view/s/due")).toBeGreaterThan(0);
    expect(a.v<Row[]>("notes").some((n) => n.pinned)).toBe(true);
    expect(a.v<Row[]>("nav").map((n) => n.to)).toEqual(["home", "chores", "board", "lists", "house", "upkeep", "family"]);
    expect(a.rt.failures).toEqual([]);
  });

  it("Done earns the person's points, logs it, rotates to the next person and sets the next date", async () => {
    const a = open();
    const pts = a.row("view/members", "m1").points as number;
    await a.act("complete_chore", { id: "ch1" }); // Asha (order 1), every day, 5 points, rotates
    expect(a.rt.failures).toEqual([]);
    expect(a.row("view/members", "m1").points).toBe(pts + 5);
    expect(a.row("chores", "ch1")).toMatchObject({ who: "m2", last: today });
    expect(a.row("chores", "ch1").next).toBe(ymd(new Date(Date.now() + 864e5)));
    expect((a.v<Row[]>("chorelog")[0] as Row)).toMatchObject({ chore: "Wash up after dinner", who: "Asha", points: 5, date: today });
    expect(a.v<number>("view/doneToday")).toBe(1);
  });

  it("the last person hands the turn back to the first; a 'stay' chore keeps its person; a one-time chore goes away", async () => {
    const a = open();
    await a.set("/chores/0/who", "m4");
    await a.act("complete_chore", { id: "ch1" });
    expect(a.row("chores", "ch1").who).toBe("m1");
    await a.act("complete_chore", { id: "ch3" }); // Mira's "stay" chore
    expect(a.row("chores", "ch3").who).toBe("m3");
    await a.set("/chores/3/every", "once");
    await a.act("complete_chore", { id: "ch4" });
    expect(a.row("chores", "ch4")).toBeUndefined();
  });

  it("Skip passes the turn on without points", async () => {
    const a = open();
    const pts = a.row("view/members", "m1").points;
    await a.act("skip_chore", { id: "ch1" });
    expect(a.row("chores", "ch1").who).toBe("m2");
    expect(a.row("view/members", "m1").points).toBe(pts);
    expect(a.v<Row[]>("chorelog").some((l) => l.id === "new")).toBe(false);
  });

  it("a chore saves from its form, and is refused without a name", async () => {
    const a = open();
    await a.act("new_chore");
    expect(a.rt.current).toBe("chore");
    await a.act("save_chore");
    expect(a.toasts.at(-1)).toMatch(/Fix the marked fields/);
    await a.set("/draft/chore/title", "Feed the neighbours' fish");
    await a.set("/draft/chore/who", ["m2"]);
    await a.set("/draft/chore/every", ["week"]);
    await a.act("save_chore");
    expect(a.v<Row[]>("chores").at(-1)).toMatchObject({ title: "Feed the neighbours' fish", who: "m2", every: "week" });
  });

  it("rewards: claiming needs the points, takes them, and is kept in the history", async () => {
    const a = open();
    await a.set("/ui/spender", ["m4"]); // Kabir has 40
    await a.act("claim", { id: "rw4" }); // 60 points
    expect(a.toasts.at(-1)).toMatch(/needs 20 more points/);
    expect(a.row("view/members", "m4").points).toBe(40);
    await a.act("claim", { id: "rw3" }); // 40 points
    expect(a.row("view/members", "m4").points).toBe(0);
    expect(a.v<Row[]>("claims")[0]).toMatchObject({ who: "Kabir", reward: "Stay up 30 minutes late", cost: 40 });
  });

  it("the board: a quick note posts, pinning moves it to the pinned list", async () => {
    const a = open();
    const n = a.v<Row[]>("notes").length;
    await a.set("/ui/qn", "Dinner at seven");
    await a.act("quick_note");
    expect(a.v<Row[]>("notes")).toHaveLength(n + 1);
    const id = (a.v<Row[]>("notes")[0] as Row).id;
    await a.act("pin_note", { id });
    expect(a.v<Row[]>("view/pinned").some((x) => x.id === id)).toBe(true);
  });

  it("lists: add to the chosen list, tick, clear what is got", async () => {
    const a = open();
    await a.set("/ui/ls", ["To-do"]);
    await a.set("/ui/quick", "Renew the library cards");
    await a.act("add_shop");
    expect(a.v<Row[]>("shopping").at(-1)).toMatchObject({ name: "Renew the library cards", list: "To-do", got: false });
    expect(a.v<string>("ui/quick")).toBe("");
    const id = (a.v<Row[]>("shopping").at(-1) as Row).id;
    await a.set(`/shopping/${a.v<Row[]>("shopping").length - 1}/got`, true);
    await a.set("/ui/ls", [""]);
    await a.act("clear_done");
    expect(a.v<Row[]>("shopping").some((s) => s.id === id)).toBe(false);
    expect(a.v<Row[]>("shopping").some((s) => s.got)).toBe(false);
  });

  it("stock: running-low items go on the list once, and 'used one' flags the low ones", async () => {
    const a = open();
    expect(a.v<Row[]>("view/low").map((i) => i.name)).toContain("Light bulbs (E27)");
    const n = a.v<Row[]>("shopping").length;
    await a.act("restock_item", { id: "it9" }); // already on the list as "Light bulbs (E27)"
    expect(a.toasts.at(-1)).toMatch(/Already on the list/);
    expect(a.v<Row[]>("shopping")).toHaveLength(n);
    await a.act("restock_item", { id: "it7" });
    expect(a.v<Row[]>("shopping")).toHaveLength(n + 1);
    await a.act("use_one", { id: "it8" }); // 24 tablets, keep 10
    expect(a.v<Row[]>("view/items").find((i) => i.id === "it8")).toMatchObject({ qty: 23, low: false });
  });

  it("the running-low mark follows the count, not what was stored before another device's use", () => {
    const a = open({ ...open().rt.data, items: [{ id: "x", name: "Soap", qty: 3, min: 2, low: false }, { id: "y", name: "Salt", qty: 9, min: 2, low: true }], moves: [{ amount: 1, date: today, up: [], down: ["x"] }] } as never);
    expect(a.v<Row[]>("view/low").map((i) => i.name)).toEqual(["Soap"]);
  });

  it("an item saves with its own label code, and low stock is worked out from the count", async () => {
    const a = open();
    const next = a.v<number>("settings/nextCode");
    await a.act("new_item");
    await a.set("/draft/item/name", "Step ladder");
    await a.set("/draft/item/room", ["Garage"]);
    await a.set("/draft/item/qty", 1);
    await a.set("/draft/item/min", 2);
    await a.act("save_item");
    expect(a.v<Row[]>("items").at(-1)).toMatchObject({ name: "Step ladder", room: "Garage", code: `HH-${next}`, low: true });
    expect(a.v<number>("settings/nextCode")).toBe(next + 1);
  });

  it("upkeep: Done logs it, sets the next date from today and counts the cost", async () => {
    const a = open();
    const cost = a.v<number>("view/s/upYear");
    expect(a.v<number>("view/s/upOver")).toBeGreaterThan(0);
    await a.act("done_task", { id: "up1" }); // the HVAC filter, 18
    expect(a.rt.failures).toEqual([]);
    expect(a.row("upkeep", "up1")).toMatchObject({ last: today });
    expect((a.row("upkeep", "up1").next as string) > today).toBe(true);
    expect(a.v<Row[]>("upkeeplog")[0]).toMatchObject({ title: "Replace the HVAC filter", date: today, cost: 18 });
    expect(a.v<number>("view/s/upYear")).toBe(cost + 18);
  });

  it("empty states offer a start: starter chores and common upkeep tasks", async () => {
    const a = open({ chores: [], upkeep: [] });
    expect(a.v<Row[]>("view/choresEmpty")).toHaveLength(1);
    await a.act("seed_chores");
    expect(a.v<Row[]>("chores")).toHaveLength(3);
    expect(a.v<Row[]>("view/choresEmpty")).toHaveLength(0);
    await a.act("seed_upkeep");
    expect(a.v<Row[]>("upkeep")).toHaveLength(6);
  });

  describe("data saved by the earlier Household OS opens unchanged", () => {
    it("every list it had is still there, byte for byte, and the app runs on it", async () => {
      const old = before();
      const a = open(structuredClone(old));
      expect(a.rt.failures).toEqual([]);
      for (const list of ["members", "accounts", "txns", "budgets", "bills", "chores", "chorelog", "rewards", "recipes", "ingredients", "meals", "events"]) expect(a.v(list), list).toEqual(old[list]);
      expect(a.v<number>("view/legacy")).toBeGreaterThan(30); // money, meals and pantry records are counted on the Family screen
      expect(a.v<Row[]>("nav").map((n) => n.to)).toContain("lists"); // its nav pointed at screens that moved: the new one is used
      expect(a.v<number>("$version")).toBe(1);
    });

    it("pantry rows become stock in Home, shopping rows join Groceries, and nothing runs twice", async () => {
      const old = before();
      const pantry = old.pantry as Row[], shopping = old.shopping as Row[], items = (old.items as Row[]).length;
      const a = open(structuredClone(old));
      expect(a.v<Row[]>("pantry")).toEqual(pantry);
      expect(a.v<Row[]>("items")).toHaveLength(items + pantry.length);
      expect(a.v<Row[]>("items").slice(items).map((i) => i.name)).toEqual(pantry.map((p) => p.name));
      expect(a.v<Row[]>("shopping").map((s) => s.list)).toEqual(shopping.map(() => "Groceries"));
      const again = open(structuredClone(a.rt.data) as Row);
      expect(again.v<Row[]>("items")).toHaveLength(items + pantry.length);
    });

    it("an old chore (no room, turn or last) can still be done, and an old item still opens", async () => {
      const a = open(structuredClone(before()));
      const c = (a.v<Row[]>("chores")[0] as Row), who = c.who, pts = a.row("view/members", who as string).points as number;
      await a.act("complete_chore", { id: c.id });
      expect(a.rt.failures).toEqual([]);
      expect(a.row("view/members", who as string).points).toBe(pts + (c.points as number));
      expect(a.row("chores", c.id as string).who).not.toBe(who);
      await a.act("open_item", { id: (a.v<Row[]>("items")[0] as Row).id });
      expect(a.rt.current).toBe("item_view");
      expect(a.v<string>("view/it/name")).toBe((a.v<Row[]>("items")[0] as Row).name);
    });
  });
});
