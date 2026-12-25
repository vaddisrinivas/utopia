// The parts of the Events, People and Inventory families, used as a person would: a weekly class with its time, two bookings that overlap, a book lent out, a game for five, who was not called for a month.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { check, parsePackage } from "@utopia/runtime/package";
import { readFileSync } from "node:fs";
import { buildSpec } from "../scripts/spec-build.mjs";
import { useCatalog, type Variant } from "../scripts/lib/familygen.mjs";
import { make, open } from "./support/families";

const J = (f: string) => JSON.parse(readFileSync(f, "utf8"));
useCatalog({ part: (id) => J(`catalog/parts/${id}.json`), template: (f) => J(`catalog/families/${f}.template.json`) });
beforeEach(() => void vi.useFakeTimers({ now: new Date("2026-12-23T10:00"), toFake: ["Date"] }));
afterEach(() => void vi.useRealTimers());

const text = (key: string, label = key) => ({ key, label, type: "text" as const }), date = (key: string, label = key) => ({ key, label, type: "date" as const }), num = (key: string, label = key) => ({ key, label, type: "number" as const }), bool = (key: string, label = key) => ({ key, label, type: "bool" as const });
const app = (family: string, fields: Variant["fields"], w: string[]): Variant => ({ family, id: "t-app", name: "Test", icon: "home", color: "#446688", desc: "For a test.", item: "thing", items: "things", seed: [], fields, with: w });
const names = (rows: Record<string, unknown>[]) => rows.map((r) => r.name);
const start = (v: Variant, things: object[], more: object = {}) => { const pkg = make(v); expect(check(pkg, false, true)).toEqual([]); return open(pkg, { things, ...more }); };

it("a weekly class shows on each of its days with its time, and is announced an hour before, every week", async () => {
  const a = start(app("events", [text("name"), date("date", "Date")], ["agenda"]), [{ id: "old", name: "From 2.8.7", date: "2026-12-24" }, { id: "gone", name: "Past", date: "2026-12-01" }]);
  await a.act("new"); await a.set("/draft/name", "Yoga"); await a.set("/draft/date", "2026-12-23"); await a.set("/draft/at", "18:30"); await a.set("/draft/rule", ["FREQ=WEEKLY"]); await a.set("/draft/remind", true); await a.act("save");
  expect(a.rows("things")[0]).toMatchObject({ at: "18:30", rule: "FREQ=WEEKLY" });
  expect(a.rows("view/agenda").map((r) => [r.name, r.date])).toEqual([["Yoga", "2026-12-23"], ["From 2.8.7", "2026-12-24"], ["Yoga", "2026-12-30"], ["Yoga", "2027-01-06"], ["Yoga", "2027-01-13"]]);
  const said = a.native.filter(([k]) => k === "notify").map(([, x]) => x as Record<string, string>);
  expect(said.at(-1)).toMatchObject({ at: new Date("2026-12-23T17:30").toISOString(), repeat: "week" });
  await a.act("edit", { id: a.rows("things")[0].id }); await a.set("/draft/name", "Yoga 2"); await a.act("save");
  expect(a.rows("things")[0]).toMatchObject({ name: "Yoga 2", rule: "FREQ=WEEKLY" });
  expect(a.rt.failures).toEqual([]);
});

it("two bookings that overlap are named; leaving on the day the next one comes is fine, and one never overlaps itself", async () => {
  const a = start(app("events", [text("name"), date("in", "Check-in"), date("until", "Check-out")], ["clash"]), [{ id: "a", name: "Inn", in: "2026-12-24", until: "2026-12-27" }, { id: "b", name: "Loft", in: "2027-01-02", until: "2027-01-05" }]);
  await a.act("new"); expect(a.rows("view/clash")).toEqual([]);
  await a.set("/draft/in", "2026-12-27"); await a.set("/draft/until", "2026-12-30"); expect(a.rows("view/clash")).toEqual([]);
  await a.set("/draft/in", "2026-12-26"); expect(names(a.rows("view/clash"))).toEqual(["Inn"]);
  await a.act("edit", { id: "a" }); expect(a.rows("view/clash")).toEqual([]);
});

it("what comes back every year moves on with one tap, and a birthday gets a year older", async () => {
  const a = start(app("events", [text("name"), date("date", "Birthday"), num("turning"), bool("card")], ["nextyear"]), [{ id: "a", name: "Maya", date: "2026-12-20", turning: 30, card: true }]);
  await a.act("next_year", { id: "a", d: "2026-12-20", n: 30 });
  expect(a.rows("things")).toMatchObject([{ date: "2027-12-20", turning: 31, card: false }]);
});

it("lent to Ada, late, back again: who has it, and who had it", async () => {
  const a = start(app("inventory", [text("name"), num("value")], ["lent"]), [{ id: "drill", name: "Drill", value: 80 }, { id: "saw", name: "Saw", value: 20 }]);
  await a.act("edit", { id: "drill" }); await a.set("/draft/lent_to", "Ada"); await a.set("/draft/back_by", "2026-12-20"); await a.act("save");
  expect(a.rows("view/lent")).toMatchObject([{ name: "Drill", lent_to: "Ada", lent_on: "2026-12-23", back_by: "2026-12-20" }]);
  expect(a.at("view/s/overdue")).toBe(1);
  vi.setSystemTime(new Date("2026-12-26T10:00"));
  await a.act("edit", { id: "drill" }); await a.act("save"); expect(a.rows("view/lent")[0].lent_on).toBe("2026-12-23"); // since when does not move
  await a.act("lent_back", { id: "drill" }); await a.act("lent_back", { id: "drill" });
  expect([a.rows("view/lent"), a.at("view/s/overdue")]).toEqual([[], 0]);
  expect(a.rows("loans")).toMatchObject([{ what: "Drill", who: "Ada", out: "2026-12-23", back: "2026-12-26" }]);
  expect(a.rt.failures).toEqual([]);
});

it("a second Abbey Road is noticed while typing, the one that is open is not its own double", async () => {
  const a = start(app("inventory", [text("name")], ["double"]), [{ id: "a", name: "Abbey Road" }, { id: "b", name: "Blue" }]);
  await a.act("new"); expect(a.rows("view/same")).toEqual([]);
  await a.set("/draft/name", "abbey r"); expect(names(a.rows("view/same"))).toEqual(["Abbey Road"]);
  await a.act("edit", { id: "a" }); expect(a.rows("view/same")).toEqual([]);
});

it("only the games that fit five people; none chosen shows them all", async () => {
  const games = [{ id: "a", name: "Chess", min: 2, max: 2 }, { id: "b", name: "Catan", min: 3, max: 4 }, { id: "c", name: "Codenames", min: 4, max: 8 }], fits = async (a: ReturnType<typeof open>, n: unknown) => { await a.set("/ui/players", n); return names(a.rows("view/list")); };
  const both = start(app("inventory", [text("name"), num("min"), num("max")], ["players"]), games), most = start(app("inventory", [text("name"), num("max")], ["players"]), games);
  expect([await fits(both, "5"), await fits(both, 2), await fits(both, ""), await fits(most, 3)]).toEqual([["Codenames"], ["Chess"], ["Catan", "Chess", "Codenames"], ["Catan", "Codenames"]]);
});

it("the chip leaves what is not ticked, and what is ticked is not late", async () => {
  const a = start(app("inventory", [text("name"), date("due", "Due"), bool("back", "Returned")], ["stillopen"]), [{ id: "a", name: "Ladder", due: "2026-12-05", back: true }, { id: "b", name: "Saw", due: "2026-12-06", back: false }, { id: "c", name: "No answer yet", due: "2026-12-30" }]);
  expect(a.at("view/s/late")).toBe(1);
  await a.set("/ui/open", ["open"]); expect(names(a.rows("view/list"))).toEqual(["Saw", "No answer yet"]);
});

it("everything with the same parent, newest first", async () => {
  const a = start(app("people", [text("name"), text("topic"), date("date", "Date")], ["pastwith"]), [{ id: "a", name: "Mrs. Cole", topic: "Grades", date: "2026-11-01" }, { id: "b", name: "Mrs. Cole", topic: "Praise", date: "2026-12-01" }, { id: "c", name: "Mr. Oh", topic: "Late", date: "2026-12-02" }, { id: "d", name: "Mrs. Cole", topic: "Trip", date: "2026-12-10" }]);
  expect(a.rows("view/past")).toEqual([]);
  await a.act("edit", { id: "a" }); expect(a.rows("view/past").map((r) => r.topic)).toEqual(["Trip", "Praise"]);
});

it("who was not talked to for a month; one tap writes it down, and so does a note", async () => {
  const a = start(app("people", [text("name"), date("last", "Last talked"), bool("due", "Call soon")], ["talks"]), [{ id: "m", name: "Maya", last: "2026-11-02", due: true }, { id: "r", name: "Raj", last: "2026-12-20", due: false }]);
  expect(names(a.rows("view/quiet"))).toEqual(["Maya"]);
  await a.act("talked", { id: "m" });
  expect([a.rows("view/quiet"), a.rows("things")[0]]).toMatchObject([[], { last: "2026-12-23", due: false }]);
  await a.act("edit", { id: "m" }); await a.set("/ui/said", "The new job"); await a.act("talk_note"); await a.act("save");
  expect(a.rows("talks").map((r) => [r.item, r.note])).toEqual([["m", "Talked"], ["m", "The new job"]]);
  expect(a.rows("things")[0].last).toBe("2026-12-23");
  expect(a.rt.failures).toEqual([]);
});

it("people coming: who said yes and whom they bring; a maybe brings nobody", () => {
  const rsvp = { key: "rsvp", label: "RSVP", type: "choice" as const, options: ["Yes", "No", "Maybe"] };
  const a = start(app("people", [text("name"), rsvp, num("plus")], ["coming"]), [{ id: "a", name: "Priya", rsvp: "Yes", plus: 1 }, { id: "b", name: "Tom", rsvp: "Maybe", plus: 3 }, { id: "c", name: "Eve", rsvp: "Yes" }]);
  expect(a.at("view/s/coming")).toBe(3);
});

it("the total of a coin list is the money, not the years", () => {
  const a = start(app("inventory", [text("name"), num("year"), { ...num("value"), unit: "$" }], ["money"]), [{ id: "a", name: "Penny", year: 1944, value: 3 }, { id: "b", name: "Dime", year: 1950, value: 4.5 }]);
  expect(Number(a.at("view/s/money"))).toBe(7.5);
});

it("a renewed library book is still due, a returned one is not", () => {
  const a = open(parsePackage(JSON.parse(buildSpec(J("specs/apps/library-holds.spec.json")))), { holds: [{ id: "a", title: "A", due: "2026-12-20", status: "Borrowed", renewed: true }, { id: "b", title: "B", due: "2026-12-24", status: "Borrowed", renewed: true }, { id: "c", title: "C", due: "2026-12-20", status: "Returned" }] });
  expect([a.at("view/s/late"), a.at("view/s/soon")]).toEqual([1, 1]);
});

it("the pantry and the party bar say what to buy, also from rows of 2.8.7", async () => {
  const v = J("catalog/variants/inventory/pantry-stock.json"), a = open(make(v), { staples: [{ id: "a", name: "Pasta", qty: 1, keep: 3 }, { id: "b", name: "Flour", qty: 2, keep: 2 }, { id: "c", name: "From 2.8.7", qty: 0, low: true }] });
  expect(a.rows("view/restock").map((r) => [r.name, r.left])).toEqual([["Pasta", 2]]);
  const bar = open(parsePackage(JSON.parse(buildSpec(J("specs/apps/party-bar.spec.json")))), { drinks: [{ id: "a", name: "Beer", need: 24, have: 10, done: false }, { id: "b", name: "Prosecco", need: 12, have: 12, done: true }] });
  expect(bar.rows("view/restock").map((r) => [r.name, r.left])).toEqual([["Beer", 14]]);
  await bar.act("stock_got", { id: "a", v: 24 }); expect(bar.rows("view/restock")).toEqual([]);
});

it("a gift asks for no guests until it has some, a party does; the chart averages a reading and counts jersey numbers", () => {
  const part = (family: string, id: string, more: object = {}) => { const all = JSON.stringify(make(app(family, [text("name"), date("date", "Date"), { ...num("n"), ...more }], [])).messages), at = all.indexOf(`"id":"${id}"`); return at < 0 ? "" : all.slice(at, at + 260); };
  expect(part("people", "f_guest_in")).toContain("/view/guests"); expect(part("events", "f_guest_in")).not.toContain("/view/guests");
  expect(part("people", "vega_c", { sum: false, avg: false })).toContain('"aggregate":"count"'); expect(part("people", "vega_c", { sum: false })).toContain('"aggregate":"mean"'); expect(part("people", "vega_c")).toContain('"aggregate":"sum"');
});

it("a gift goes to the contact that was picked, and the chips for a person and for what is open work together", async () => {
  const a = start(app("people", [text("gift"), text("who", "For"), { ...num("price"), unit: "$" }, bool("bought", "Bought")], ["person", "whose", "stillopen"]), [
    { id: "a", gift: "Book", who: "Ana", price: 10, bought: true }, { id: "b", gift: "Scarf", who: "Ana", price: 20, bought: false }, { id: "c", gift: "Mug", who: "Ben", price: 5, bought: false }]);
  await a.set("/ui/whose", ["Ana"]); expect(a.rows("view/list").map((r) => r.gift).sort()).toEqual(["Book", "Scarf"]);
  await a.set("/ui/open", ["open"]); expect(a.rows("view/list").map((r) => r.gift)).toEqual(["Scarf"]);
  expect(JSON.stringify((make(app("people", [text("gift"), text("who", "For")], ["person"])).utopia.actions as Record<string, unknown>).who)).toContain('"set":"/draft/who"');
});
