// The parts of the Travel and Work families, on real app files: a list used again, a day at a time, costs in several currencies, papers that run out, hours to a bill, handing over, signing.
import { expect, it, vi } from "vitest";
import { check } from "@utopia/runtime/package";
import { open, shipped } from "./support/families";

const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, "0")).join("-"); };
const clean = (a: ReturnType<typeof open>) => expect(a.rt.failures).toEqual([]);

it("packing: untick all for the next trip, keep the list under a name, and bring back only what is missing, unticked", async () => {
  const a = open(shipped("trip-packing"), { things: [{ id: "a", name: "Passport", cat: "Documents", qty: 1, packed: true }, { id: "b", name: "Socks", cat: "Clothes", qty: 4, packed: false }] });
  expect(a.at("view/s/togo")).toBe(1);
  await a.act("kit_keep"); expect(a.said.at(-1)).toBe("Give the list a name");
  await a.set("/ui/kitName", "Beach"); await a.act("kit_keep");
  await a.act("delete_row", { id: "b" }); await a.act("again");
  expect(a.rows("things").map((r) => [r.name, r.packed])).toEqual([["Passport", false]]);
  await a.act("toggle", { id: "a", v: false });
  await a.act("kit_use", { id: a.rows("kits")[0].id });
  expect(a.rows("things").map((r) => [r.name, r.cat, r.qty, r.packed])).toEqual([["Socks", "Clothes", 4, false], ["Passport", "Documents", 1, true]]);
  expect(new Set(a.rows("things").map((r) => r.id)).size).toBe(2);
  await a.act("kit_del", { id: a.rows("kits")[0].id });
  expect([a.rows("kits"), a.rows("kitrows")]).toEqual([[], []]);
  clean(a);
});

it("day by day: opens on the next day that has something, in order of time, and stops at both ends", async () => {
  const row = (id: string, d: string, time: string) => ({ id, name: id, day: d, time, kind: "Food", cost: 0 });
  const a = open(shipped("itinerary-day"), { stops: [row("late", day(2), "20:00"), row("early", day(2), "9:30"), row("noon", day(2), "12:00"), row("gone", day(-3), "8:00"), row("after", day(5), ""), row("undated", "", "7:00")] });
  expect(a.rows("view/dayrows").map((r) => r.id)).toEqual(["early", "noon", "late"]);
  expect([a.at("view/dayno"), a.at<unknown[]>("view/days").length]).toEqual([2, 3]);
  await a.act("day_go", { to: a.at("view/daynext/0/day") }); expect(a.at("view/pday")).toBe(day(5));
  await a.act("day_go", { to: a.at("view/daynext/0/day") }); expect(a.at("view/pday")).toBe(day(5));
  await a.act("day_go", { to: a.at("view/dayprev/0/day") }); await a.act("day_go", { to: a.at("view/dayprev/0/day") });
  expect(a.rows("view/dayrows").map((r) => r.id)).toEqual(["gone"]);
  clean(a);
});

it("a shared trip: euros are settled in euros, dollars in dollars, and a plan never stays under the other currency", async () => {
  const row = (id: string, amt: number, who: string, cur?: string) => ({ id, what: id, date: day(0), amt, who, ...(cur ? { cur } : {}) });
  const a = open(shipped("trip-share"), { costs: [row("fuel", 90, "Ana"), row("dinner", 30, "Ben", "EUR"), row("toll", 30, "Ana", "EUR"), row("fare", 60, "Cleo", "EUR")], people: ["Ana", "Ben", "Cleo"].map((name) => ({ id: name, name })) });
  const plan = () => a.rows("ui/plan").map((p) => [p.from, p.to, p.amount]);
  expect([a.at("view/s/money"), a.at("view/other")]).toEqual(["90", [{ label: "EUR", value: 120 }]]);
  await a.act("settle_in"); expect(plan()).toEqual([["Ben", "Ana", 30], ["Cleo", "Ana", 30]]);
  await a.set("/ui/setcur", ["EUR"]);
  expect(a.at("ui/doneCur")).not.toBe(a.at("view/setcur")); // the old plan is hidden
  await a.act("settle_in"); expect(plan()).toEqual([["Ana", "Cleo", 10], ["Ben", "Cleo", 10]]);
  clean(a);
});

it("settles in the coins a currency has: whole yen, a thousandth of a dinar, and the coin left over is given out so that the sum is right", async () => {
  const row = (id: string, amt: number, who: string, cur: string) => ({ id, what: id, date: day(0), amt, who, cur });
  const a = open(shipped("trip-share"), { costs: [row("ramen", 100, "Ana", "JPY"), row("rent", 100, "Ana", "KWD"), row("hotel", 100, "Ana", "EUR"), row("odd", 10.5, "Ben", "CLP"), row("tea", 1000, "Ana", "CLP")], people: ["Ana", "Ben", "Cleo"].map((name) => ({ id: name, name })) });
  const settle = async (cur: string) => { await a.set("/ui/setcur", [cur]); await a.act("settle_in"); return a.rows("ui/plan").map((p) => [p.from, p.to, p.amount]); };
  // Ana's own part takes the coin left over, so the others owe the same
  expect(await settle("JPY")).toEqual([["Ben", "Ana", 33], ["Cleo", "Ana", 33]]);
  expect(await settle("KWD")).toEqual([["Ben", "Ana", 33.333], ["Cleo", "Ana", 33.333]]);
  expect(await settle("EUR")).toEqual([["Ben", "Ana", 33.33], ["Cleo", "Ana", 33.33]]);
  const odd = await settle("CLP"); // an amount no coin fits is still settled, in whole pesos
  expect(a.said).toEqual([]); expect(odd.every(([, , n]) => Number.isInteger(n))).toBe(true);
  expect(odd.reduce((t, [, , n]) => t + (n as number), 0)).toBe(663);
  await a.set("/people", ["Ana", "Ben"].map((name) => ({ id: name, name }))); await a.set("/costs", [row("x", 5, "Cleo", "JPY")]); await settle("JPY");
  expect(a.said.at(-1)).toBe("Someone who paid is not under People. Add them first.");
  clean(a);
});

it("the timer runs on while the app is closed: opened an hour later it still says since when, and stopping writes down that hour, ready for the bill", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 14, 9, 5) });
  try {
    for (const [id, list, field, want] of [["timetrack-client-clock", "sessions", "hours", 1], ["timetrack-task-timer", "entries", "mins", 60]] as const) {
      vi.setSystemTime(new Date(2026, 11, 14, 9, 5));
      let kept: object = {};
      const one = open(shipped(id), { [list]: [] }, (x) => { kept = structuredClone(x); }); await one.act("timer_toggle");
      vi.setSystemTime(new Date(2026, 11, 14, 10, 5));
      const two = open(shipped(id), kept);
      const note = shipped(id).messages.flatMap((m) => ("createSurface" in m ? (m.createSurface as unknown as { components: { id: string; text: unknown }[] }).components : [])).find((x) => x.id === "tm_note")!;
      expect((two.rt as unknown as { eval(v: unknown, e: object): unknown }).eval(note.text, {})).toMatch(/^Running since .*9:05/);
      await two.act("timer_toggle");
      expect(two.rows(list)).toHaveLength(1); expect(two.rows(list)[0][field]).toBe(want);
      expect(two.at("ui/t0")).toBe("");
      if (id === "timetrack-client-clock") { // who it was for is asked at once, and it counts as billable
        expect(two.rt.current).toBe("edit");
        await two.set("/draft/client", "Acme"); await two.act("save"); await two.set("/settings/rate", 50); await two.set("/ui/billFor", ["Acme"]); await two.act("bill_make");
        expect(two.rows("bills")[0]).toMatchObject({ client: "Acme", hours: 1, amount: 50 });
      }
      clean(one); clean(two);
    }
  } finally { vi.useRealTimers(); }
});

it("papers: a passport is named before it runs out, with the lead time you set, also when it is ticked ready", async () => {
  const doc = (id: string, exp: string, ready = true) => ({ id, name: id, exp, kind: "Passport", ready });
  const a = open(shipped("visa-docs"), { documents: [doc("soon", day(60)), doc("far", day(300)), doc("over", day(-2)), doc("none", "")] });
  expect(a.rows("view/expiring").map((r) => r.id)).toEqual(["over", "soon"]);
  await a.set("/settings/ahead", 365);
  expect(a.rows("view/expiring").map((r) => r.id)).toEqual(["over", "soon", "far"]);
  const c = open(shipped("contract-dates"), { contracts: [{ id: "x", name: "Lease", ends: day(20), type: "Lease", renewed: true }, { id: "y", name: "Retainer", ends: day(20), type: "Client", renewed: false }] });
  expect(c.rows("view/expiring").map((r) => r.id)).toEqual(["y"]); // renewed: nothing to do
  clean(a);
});

it("a place you have not been to: found by its name; one without a position is not pinned in the sea", async () => {
  const a = open(shipped("pin-lists"), { pins: [{ id: "a", name: "Alfama", list: "Views", city: "Lisbon", visited: false, lat: 0, lng: 0 }, { id: "b", name: "Here", list: "Views", city: "", visited: false, lat: 38.7, lng: -9.1 }] });
  expect(a.rows("view/mapped").map((r) => r.id)).toEqual(["b"]);
  await a.act("way", { to: "Alfama Lisbon" }); expect(a.native.at(-1)).toEqual(["navigate", { to: "Alfama Lisbon" }]);
  await a.act("directions", { lat: 0, lng: 0 }); expect(a.said.at(-1)).toBe("No place saved for this one");
  clean(a);
});

const hours = (id: string, client: string, h: number, billable = true, date = day(0)) => ({ id, task: id, client, date, hours: h, billable });
it("hours to a bill: only that client's billable hours, once; taking the bill back frees them, and a copy is not on it", async () => {
  const a = open(shipped("timetrack-client-clock"), { sessions: [hours("logo", "Acme", 3), hours("call", "Acme", 0.1), hours("free", "Acme", 5, false), hours("site", "Nova", 2)] });
  await a.set("/ui/billFor", ["Acme"]);
  await a.act("bill_make"); expect([a.said.at(-1), a.rows("bills")]).toEqual(["Set your rate for an hour in the app's settings first", []]);
  await a.set("/settings/rate", 33.35); await a.act("bill_make");
  expect(a.rows("bills")[0]).toMatchObject({ client: "Acme", hours: 3.1, amount: 103.39 });
  const file = (a.native.at(-1)![1] as { text: string }).text;
  for (const w of ["Acme", "logo", "call", "$103.39"]) expect(file).toContain(w);
  for (const w of ["free", "site"]) expect(file).not.toContain(w);
  expect(a.at<{ value: string }[]>("view/billWho").map((o) => o.value)).toEqual(["Nova"]);
  await a.act("dup", a.rows("sessions").find((r) => r.id === "logo"));
  expect(a.rows("view/unbilled").map((r) => r.task)).toEqual(["logo", "site"]);
  await a.act("bill_undo", { id: a.rows("bills")[0].id });
  expect([a.rows("bills").length, a.rows("view/unbilled").length]).toEqual([0, 4]);
  clean(a);
});

it("the week starts on Monday and is measured against the target; a year's leave against the allowance", async () => {
  const a = open(shipped("timetrack-client-clock"), { sessions: [hours("now", "Acme", 7.5), hours("old", "Acme", 40, true, day(-8)), hours("ahead", "Acme", 9, true, day(8))] });
  await a.set("/settings/week", 40);
  expect([a.at("view/s/thisweek"), a.at("view/weekSays")]).toEqual([7.5, "32.5 h left of 40"]);
  const y = new Date().getFullYear(), leave = (id: string, start: string, days: number) => ({ id, reason: id, start, days, approved: true });
  const l = open(shipped("leave-planner"), { leaves: [leave("a", `${y}-01-01`, 2), leave("b", `${y}-12-31`, 6), leave("c", `${y - 1}-12-31`, 9), leave("d", `${y + 1}-01-01`, 9)] });
  await l.set("/settings/year", 25);
  expect(l.at("view/usedSays")).toBe("17 of 25 left");
  clean(a); clean(l);
});

it("hands a bug to a colleague with a note, and shows only what is whose", async () => {
  const bug = (id: string, owner: string) => ({ id, title: id, sev: "Low", state: "Open", owner });
  const a = open(shipped("kanban-bug-lane"), { bugs: [bug("crash", "Ana"), bug("typo", "Ben")] });
  await a.act("edit", { id: "crash" }); await a.act("hand_over"); expect(a.said.at(-1)).toBe("Who takes it over?");
  await a.set("/ui/hoTo", "Ben"); await a.set("/ui/hoNote", "Only on old phones"); await a.act("hand_over"); await a.act("save");
  expect(a.rows("bugs").find((r) => r.id === "crash")?.owner).toBe("Ben");
  expect(a.rows("handovers")).toMatchObject([{ parent: "crash", was: "Ana", to: "Ben", note: "Only on old phones", on: day(0) }]);
  await a.set("/ui/who", ["Ben"]); expect(a.rows("view/list")).toHaveLength(2);
  await a.set("/ui/who", ["Ana"]); expect(a.rows("view/list")).toEqual([]);
  clean(a);
});

it("a field visit: the signature keeps its day through a later edit, and a copy of the visit is unsigned", async () => {
  const a = open(shipped("mobile-mechanic"), { calls: [{ id: "v", job: "Brakes", cust: "Yee", date: day(-1), amt: 70, paid: false }] });
  await a.act("edit", { id: "v" }); await a.set("/draft/sign", "M0 0L9 9"); await a.set("/draft/signedBy", "Yee"); await a.act("save");
  await a.act("edit", { id: "v" }); await a.set("/draft/job", "Front brakes"); await a.act("save");
  expect(a.rows("calls")[0]).toMatchObject({ job: "Front brakes", sign: "M0 0L9 9", signedBy: "Yee", signedOn: day(0) });
  await a.act("dup", a.rows("calls")[0]);
  expect(a.rows("calls")[0]).toMatchObject({ job: "Front brakes", sign: "", signedOn: "" });
  expect(a.at("view/s/unsettled")).toBe("$140.00");
  clean(a);
});

it("a meeting's action items: added inside it, open ones from every meeting together, the first due on top", async () => {
  const a = open(shipped("meeting-notes"), { meetings: [{ id: "m", title: "Sync", date: day(0), type: "Team", notes: "" }] });
  await a.act("edit", { id: "m" });
  for (const [name, due] of [["Later", day(9)], ["First", day(1)]]) { await a.set("/ui/todo", { name, who: "Ana", due }); await a.act("ai_add"); }
  expect(a.rows("view/aiopen").map((r) => [r.name, r.parent])).toEqual([["First", "m"], ["Later", "m"]]);
  await a.act("ai_tick", { id: a.rows("view/aiopen")[0].id, v: false });
  expect(a.rows("view/aiopen").map((r) => r.name)).toEqual(["Later"]);
  await a.set("/ui/ai", "An answer"); expect(a.at("/ui/todo/name")).toBe(""); // the AI's answer has a place of its own
  await a.set("/draft/notes", "Ship it"); await a.act("ai_send");
  expect(String(a.native.at(-1)![1]).split("\n").map((l) => l.replace(/ · .*/, ""))).toEqual(["Sync", "", "Ship it", "", "Action items", "• Later", "✓ First"]);
  clean(a);
});

it("a room given twice for one slot is said; correcting it clears the words", async () => {
  const b = (id: string, slot: string) => ({ id, room: "Atlas", date: day(1), slot, team: id });
  const a = open(shipped("meeting-room-bookings"), { bookings: [b("Design", "Morning"), b("Sales", "Afternoon")] });
  await a.act("edit", { id: "Sales" }); await a.set("/draft/slot", ["Morning"]); await a.act("save");
  expect(a.at("ui/clash")).toMatch(/^Atlas is taken twice: .*Morning$/);
  await a.act("edit", { id: "Sales" }); await a.set("/draft/slot", ["Evening"]); await a.act("save");
  expect(a.at("ui/clash")).toBe("");
  clean(a);
});

it("a pipeline adds up only what is still open; late is only what has a date and is not done", () => {
  const deal = (id: string, stage: string, value: number) => ({ id, deal: id, stage, value, close: "" });
  expect(open(shipped("crm-deal-stages"), { deals: [deal("a", "Lead", 100.1), deal("b", "Won", 900), deal("c", "Proposal", 200.2)] }).at("view/s/open")).toBe("300.3");
  const t = (id: string, due: string, done: boolean) => ({ id, name: id, who: "", due, done });
  expect(open(shipped("group-trip"), { tasks: [t("late", day(-1), false), t("done", day(-1), true), t("undated", "", false)] }).at("view/s/late")).toBe(1);
});

it("what is next: today and tomorrow are said in words, and no clock runs for a day that is here or when nothing is coming", () => {
  const cd = (when?: number) => {
    const a = open(shipped("flight-watch"), { flights: when === undefined ? [] : [{ id: "f", name: "BA 12", date: day(when), route: "", from: "" }] }), c = shipped("flight-watch").messages.flatMap((m) => ("createSurface" in m ? (m.createSurface as unknown as { components: { component: string; label: unknown; to: unknown }[] }).components : [])).find((x) => x.component === "Countdown")!;
    return [c.label, c.to].map((x) => (a.rt as unknown as { eval(v: unknown, e: object): unknown }).eval(x, {}));
  };
  expect([cd(), cd(0), cd(1), cd(9)]).toEqual([["Nothing coming up", ""], ["BA 12 is today", ""], ["BA 12 is tomorrow", day(1)], ["BA 12 in 9 days", day(9)]]);
});

it("a new paper does not run out today: it has no date until you give it one", async () => {
  const a = open(shipped("visa-docs"), { documents: [] });
  await a.act("new"); await a.set("/draft/name", "Passport"); await a.act("save");
  expect([a.rows("documents").length, a.rows("documents")[0].exp, a.rows("view/expiring")]).toEqual([1, "", []]);
  clean(a);
});

it("every part fits its app: no problem in the check", () => {
  for (const id of ["trip-packing", "itinerary-day", "trip-share", "tour-bookings", "visa-docs", "timetrack-client-clock", "kanban-bug-lane", "mobile-mechanic", "meeting-notes", "leave-planner", "meeting-room-bookings"]) expect(check(shipped(id), false, true), id).toEqual([]);
});
