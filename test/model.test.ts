// The app data model (utopia.model): relations, delete rules, unique fields, cross-field checks, drafts, process states, missing values.
import { compile } from "../scripts/lib/catalog";
import { describe, expect, it } from "vitest";
import { evaluate, ROOT_SCOPE } from "../src/a2ui";
import { CATALOG_ID, coerce, lint, utopiaCatalogSpec, type UtopiaPackage } from "../packages/runtime/package";
import { checkV1 as check } from "./support/v1";
import { AppRuntime } from "../packages/runtime/runtime";
import { readFileSync } from "node:fs";
import { csvLists, exportCsv, parseImport } from "../packages/blocks/csv";

type O = Record<string, any>;
const base = (): O => ({
  name: "Trips", description: "Trips and their stops.",
  utopia: {
    v: 1, id: "trips",
    lists: { trips: { name: "text", code: "id", start: "date", end: "date", status: "text", archived: "bool" }, stops: { place: "text", trip: "id" }, tags: { label: "text", trips: "id" }, people: { email: "text", trip: "id" } },
    model: {
      trips: {
        unique: [{ fields: ["code"] }],
        required: ["name", "start", "end"],
        checks: [{ fields: ["start", "end"], rule: { "@call": "lt", args: { a: { "@call": "daysBetween", args: { from: { "@path": "/$row/end" }, to: { "@path": "/$row/start" } } }, b: 1 } }, message: "End must not be before start" }],
        states: { field: "status", start: "draft", moves: { draft: { booked: ["start"] }, booked: { done: [], draft: [] } } },
      },
      stops: { relations: { trip: { to: "trips", kind: "one-to-many", onDelete: "cascade" } } },
      tags: { relations: { trips: { to: "trips", kind: "many-to-many", onDelete: "detach" } } },
      people: { unique: [{ fields: ["email"] }], relations: { trip: { to: "trips", kind: "one-to-one", onDelete: "block" } } },
    },
    actions: {
      addTrip: [{ add: "/trips", item: { "@path": "/$event/trip" } }],
      saveTrip: [{ add: "/trips", item: { "@path": "/$event/trip" }, submit: true }],
      patchTrip: [{ patch: "/trips", id: { "@path": "/$event/id" }, with: { "@path": "/$event/with" } }],
      addStop: [{ add: "/stops", item: { "@path": "/$event/stop" } }],
      addPerson: [{ add: "/people", item: { "@path": "/$event/p" } }],
      del: [{ remove: "/trips", id: { "@path": "/$event/id" } }],
    },
  },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { trips: [{ id: "t1", name: "Rome", code: "007", start: "2026-05-01", end: "2026-05-04", status: "booked", archived: false }], stops: [{ id: "s1", place: "Forum", trip: "t1" }], tags: [{ id: "g1", label: "food", trips: ["t1"] }], people: [] }, components: [{ id: "root", component: "Text", text: "Trips" }] } }],
});
const app = (edit?: (p: O) => void) => { const p = base(); edit?.(p); return p as unknown as UtopiaPackage; };
const open = (p = app()) => { const saved: O[] = [], toasts: string[] = [], rt = new AppRuntime(p, undefined, { save: (d) => void saved.push(d), toast: (m) => void toasts.push(m) }); return { rt, saved, toasts, run: (name: string, ev: O = {}) => rt.onAction({ version: "1.0", action: { name, surfaceId: "home", sourceComponentId: "x", timestamp: "", context: ev } } as never) }; };

describe("checking the model", () => {
  it("the sample passes check()", () => expect(check(app())).toEqual([]));
  it.each<[string, (p: O) => void, RegExp]>([
    ["relation to nothing", (p) => void (p.utopia.model.stops.relations.trip.to = "nope"), /"to" must name another list/],
    ["bad kind", (p) => void (p.utopia.model.stops.relations.trip.kind = "some"), /kind must be one of/],
    ["many-to-many cascade", (p) => void (p.utopia.model.tags.relations.trips.onDelete = "cascade"), /can only block or detach/],
    ["archive needs archived", (p) => void (p.utopia.model.stops.relations.trip.onDelete = "archive"), /bool field "archived"/],
    ["unique on a missing field", (p) => void (p.utopia.model.trips.unique[0].fields = ["nope"]), /not a field of trips/],
    ["check reads a missing field", (p) => void (p.utopia.model.trips.checks[0].rule = { "@path": "/$row/nope" }), /reads \/\$row\/nope/],
    ["state unreachable", (p) => void (p.utopia.model.trips.states.moves.lost = { draft: [] }), /"lost" can't be reached/],
    ["move needs a missing field", (p) => void (p.utopia.model.trips.states.moves.draft.booked = ["nope"]), /not a field of trips/],
    ["model for a non-list", (p) => void (p.utopia.model.ghosts = {}), /not a list with a shape/],
    ["starting data breaks a relation", (p) => void (p.messages[0].createSurface.dataModel.stops[0].trip = "zzz"), /no trips row with id zzz/],
  ])("refuses %s", (_, edit, msg) => expect(check(app(edit)).join("\n")).toMatch(msg));
  it("lints a code held as a number, and a list nothing ever submits", () => {
    expect(lint(app((p) => void (p.utopia.lists.trips.code = "number"))).join("\n")).toMatch(/code looks like an identifier/);
    expect(lint(app((p) => void delete p.utopia.actions.saveTrip)).join("\n")).toMatch(/no action saves it with "submit": true/);
    expect(lint(app()).join("\n")).not.toMatch(/submit/);
  });
});

describe("identifiers are identifiers", () => {
  it("coerce keeps 007, and never numbers an id", () => {
    expect(coerce("007", "number")).toBe("007");
    expect(coerce("1,200", "number")).toBe(1200);
    expect(coerce("0.5", "number")).toBe(0.5);
    expect(coerce("007", "id")).toBe("007");
    expect(coerce("12", "id")).toBe("12");
  });
  it("a CSV round trip keeps leading zeros and the markers", () => {
    const p = app(), data = { trips: [{ id: "a", name: "X", code: "007", start: { missing: "unknown" } }] } as never;
    expect(csvLists(p, data)).toContain("trips");
    const back = parseImport(p, data, "trips", exportCsv(p, data, "trips")).items[0];
    expect(back).toMatchObject({ code: "007", start: { missing: "unknown" } });
  });
});

describe("missing values", () => {
  const call = (name: string, args: O) => evaluate({ "@call": name, args }, { data: {}, scope: ROOT_SCOPE, functions: utopiaCatalogSpec.functions });
  const rows = [{ n: 4 }, { n: 0 }, { n: null }, {}, { n: { missing: "unknown" } }, { n: { missing: "n/a" } }, { n: "" }];
  it("sum, avg, min and max skip what was not answered, and keep 0", () => {
    expect(call("sum", { list: rows, field: "n" })).toBe(4);
    expect(call("avg", { list: rows, field: "n" })).toBe(2); // (4 + 0) / 2, not / 7
    expect(call("min", { list: rows, field: "n" })).toBe(0);
    expect(call("max", { list: [{ n: -3 }, { n: null }], field: "n" })).toBe(-3); // a missing 0 is not the max
    expect(call("answered", { list: rows, field: "n" })).toBe(3); // 4, 0 and "" are answers
  });
  it("unset, unknown, n/a, empty, zero and false stay distinct", () => {
    expect([null, { missing: "unknown" }, { missing: "n/a" }, "", 0, false].map((value) => call("missing", { value }))).toEqual(["unset", "unknown", "n/a", "answered", "answered", "answered"]);
    expect([0, false, ""].map((value) => call("isSet", { value }))).toEqual([true, true, true]);
    const req = (value: unknown) => (call("required", { value }) as O).valid;
    expect([0, false, "x"].map(req)).toEqual([true, true, true]);
    expect([null, "", { missing: "unknown" }, { missing: "n/a" }].map(req)).toEqual([false, false, false, false]);
  });
});

describe("running the model", () => {
  it("a record may point only at rows that exist", async () => {
    const { rt, run, toasts } = open();
    await run("addStop", { stop: { place: "Pantheon", trip: "t1" } });
    expect((rt.data.stops as O[]).length).toBe(2);
    await run("addStop", { stop: { place: "Lost", trip: "zzz" } });
    expect((rt.data.stops as O[]).length).toBe(2);
    expect(toasts.at(-1)).toMatch(/stops: trip: no trips row with id zzz/);
  });
  it("one-to-one: a second row can't take the same one", async () => {
    const { rt, run, toasts } = open();
    await run("addPerson", { p: { email: "a@example.org", trip: "t1" } });
    await run("addPerson", { p: { email: "b@example.org", trip: "t1" } });
    expect((rt.data.people as O[]).length).toBe(1);
    expect(toasts.at(-1)).toMatch(/already has one/);
  });
  it("unique fields compare after trim, case and NFC", async () => {
    const { rt, run, toasts } = open();
    await run("addPerson", { p: { email: " Ana@Example.ORG " } });
    await run("addPerson", { p: { email: "ana@example.ORG" } });
    expect((rt.data.people as O[]).length).toBe(1);
    expect(toasts.at(-1)).toMatch(/email: already used/);
    await run("addTrip", { trip: { code: "é", name: "A" } });
    await run("addTrip", { trip: { code: "é", name: "B" } }); // the same é, composed
    expect((rt.data.trips as O[]).map((t) => t.name)).toEqual(["Rome", "A"]);
    await run("addTrip", { trip: { code: "7" } }); // 007 ≠ 7: an id is compared as written
    expect((rt.data.trips as O[]).length).toBe(3);
  });
  it("a draft saves unfinished; submit demands required fields and the cross-field check, on the right fields", async () => {
    const { rt, run, toasts } = open();
    await run("addTrip", { trip: { code: "d1" } });
    expect((rt.data.trips as O[]).some((t) => t.code === "d1")).toBe(true); // draft: nothing required yet
    await run("saveTrip", { trip: { code: "d2", name: "Oslo", start: "2026-06-10" } });
    expect(toasts.at(-1)).toBe("trips: end: required");
    await run("saveTrip", { trip: { code: "d3", name: "Oslo", start: "2026-06-10", end: "2026-06-01" } });
    expect(toasts.at(-1)).toBe("trips: start: End must not be before start; end: End must not be before start");
    await run("saveTrip", { trip: { code: "d4", name: "Oslo", start: "2026-06-01", end: "2026-06-10" } });
    expect((rt.data.trips as O[]).some((t) => t.code === "d4")).toBe(true);
    const call = (name: string, args: O) => evaluate({ "@call": name, args }, { data: rt.data, scope: ROOT_SCOPE, functions: utopiaCatalogSpec.functions });
    expect((call("drafts", { of: "trips" }) as O[]).map((t) => t.code)).toEqual(["d1"]); // the only one that would not be accepted as submitted
  });
  it("errors can sit on inputs and gate buttons", async () => {
    const { rt } = open();
    const call = (name: string, args: O) => evaluate({ "@call": name, args }, { data: rt.data, scope: ROOT_SCOPE, functions: utopiaCatalogSpec.functions });
    const draft = { name: "X", start: "2026-06-10", end: "2026-06-01" };
    expect(call("fieldError", { of: "trips", value: draft, field: "end" })).toMatchObject({ valid: false, message: "End must not be before start" });
    expect(call("fieldError", { of: "trips", value: draft, field: "name" })).toEqual({ valid: true });
    expect(call("isValid", { of: "trips", value: draft })).toBe(false);
    expect(call("isValid", { of: "trips", value: { ...draft, end: "2026-06-12" } })).toBe(true);
    expect(call("recordErrors", { of: "trips", value: { name: "" } })).toMatchObject({ name: ["required"], start: ["required"] });
  });
  it("a process moves only along its declared transitions, with the fields each needs", async () => {
    const { rt, run, toasts } = open();
    await run("addTrip", { trip: { id: "t2", code: "p", name: "P" } });
    expect((rt.data.trips as O[]).find((t) => t.id === "t2")!.status).toBe("draft"); // starts at the start state
    await run("patchTrip", { id: "t2", with: { status: "done" } });
    expect(toasts.at(-1)).toMatch(/can't go from "draft" to "done"; from there: booked/);
    await run("patchTrip", { id: "t2", with: { status: "booked" } });
    expect(toasts.at(-1)).toMatch(/start: needed to go to "booked"/);
    await run("patchTrip", { id: "t2", with: { status: "booked", start: "2026-07-01" } });
    expect((rt.data.trips as O[]).find((t) => t.id === "t2")!.status).toBe("booked");
    await run("patchTrip", { id: "t2", with: { status: "oops" } });
    expect(toasts.at(-1)).toMatch(/isn't a state/);
    await run("addTrip", { trip: { code: "q", status: "done" } });
    expect(toasts.at(-1)).toMatch(/starts at "draft"/);
  });
  it("deleting follows the rules: cascade, detach, and block says what is in the way", async () => {
    const { rt, run, toasts } = open();
    await run("addPerson", { p: { email: "a@example.org", trip: "t1" } });
    await run("del", { id: "t1" });
    expect(toasts.at(-1)).toMatch(/Can't delete: 1 people still use it \(trip\)/);
    expect((rt.data.trips as O[]).length).toBe(1); // nothing happened
    await run("addPerson", { p: { email: "a@example.org", trip: "t1" } }); // (rejected as a duplicate, harmless)
    (rt.data.people as O[]).length = 0;
    rt.data = { ...rt.data, people: [] };
    await run("del", { id: "t1" });
    expect(rt.data.trips).toEqual([]);
    expect(rt.data.stops).toEqual([]); // cascade
    expect((rt.data.tags as O[])[0].trips).toEqual([]); // many-to-many detach: the tag stays
  });
  it("detach and archive keep the row; the count shows in deleteImpact for a confirmation", async () => {
    const p = app((x) => { x.utopia.model.stops.relations.trip.onDelete = "archive"; x.utopia.lists.stops.archived = "bool"; });
    const { rt, run } = open(p);
    const call = (name: string, args: O) => evaluate({ "@call": name, args }, { data: rt.data, scope: ROOT_SCOPE, functions: utopiaCatalogSpec.functions });
    expect(call("deleteImpact", { of: "trips", id: "t1" })).toEqual({ blocked: [], detach: [{ list: "tags", field: "trips", count: 1 }], archive: [{ list: "stops", field: "trip", count: 1 }], cascade: [], canDelete: true, total: 2 });
    await run("del", { id: "t1" });
    expect(rt.data.stops).toEqual([{ id: "s1", place: "Forum", trip: null, archived: true }]);
  });
  it("the declared model is mounted for functions but never saved", async () => {
    const { rt, saved, run } = open();
    expect(rt.data.$model).toBeTruthy();
    await run("addTrip", { trip: { code: "z" } });
    expect(saved.at(-1)).not.toHaveProperty("$model");
  });
});

describe("the Clients & Jobs starter", () => {
  const pkg = compile(JSON.parse(readFileSync("apps/client-jobs.utopia.json", "utf8")));
  it("passes check() and lint() clean", () => { expect(check(pkg)).toEqual([]); expect(lint(pkg)).toEqual([]); });
  it("walks a job through its states, refuses a client with jobs, and says what is in the way", async () => {
    const { rt, run, toasts } = open(pkg);
    const status = (id: string) => (rt.data.jobs as O[]).find((j) => j.id === id)!.status;
    await run("advance", { id: "j2", status: "quote" });
    expect(toasts.at(-1)).toMatch(/date: needed to go to "booked"/);
    expect(status("j2")).toBe("quote");
    await run("advance", { id: "j1", status: "booked" });
    await run("advance", { id: "j1", status: "done" });
    expect(status("j1")).toBe("paid");
    await run("askDelete", { id: "c1" });
    expect(rt.data.view).toMatchObject({ blocked: 2, impact: { canDelete: false } });
    await run("doDelete");
    expect(toasts.at(-1)).toBe("Delete this client's jobs first");
    expect((rt.data.clients as O[]).length).toBe(2);
    await run("askDelete", { id: "c2" });
    await run("doDelete");
    expect((rt.data.clients as O[]).map((c) => c.id)).toEqual(["c1"]);
  });
  it("saves a job only with its checks passing, and keeps a client's ref as written", async () => {
    const { rt, run, toasts } = open(pkg);
    await run("newJob", { client: "c1" });
    await run("saveJob");
    expect(toasts.at(-1)).toBe("Fix the marked fields first");
    expect((rt.data.jobs as O[]).length).toBe(2);
    rt.data = { ...rt.data, draft: { ...(rt.data.draft as O), j: { title: "Mural", client: "c1", date: "2026-12-10", due: "2026-12-01" } } };
    expect(JSON.stringify((await import("../src/a2ui")).evaluate({ "@call": "recordErrors", args: { of: "jobs", value: (rt.data.draft as O).j } }, { data: rt.data, scope: (await import("../src/a2ui")).ROOT_SCOPE, functions: utopiaCatalogSpec.functions }))).toMatch(/Due can't be before the job day/);
    await run("saveClient"); // the draft client is blank
    expect(toasts.at(-1)).toBe("Fix the marked fields first");
    rt.data = { ...rt.data, draft: { ...(rt.data.draft as O), c: { name: "Cedar", email: " HELLO@alder.example ", ref: "00417" } } };
    await run("saveClient");
    expect(toasts.at(-1)).toBe("Fix the marked fields first"); // trim + case: the email is Alder's; 00417 compared as written is Alder's ref
    expect((rt.data.clients as O[]).length).toBe(2);
  });
});

describe("the Field Service starter", () => {
  const pkg = compile(JSON.parse(readFileSync("apps/field-service.utopia.json", "utf8")));
  it("passes check() and lint() clean", () => { expect(check(pkg)).toEqual([]); expect(lint(pkg)).toEqual([]); });
  it("moves a job new → scheduled → on site → done → invoiced, asking for what each step needs", async () => {
    const { rt, run, toasts } = open(pkg);
    const status = (id: string) => (rt.data.jobs as O[]).find((j) => j.id === id)!.status;
    await run("advance", { id: "j2", status: "new" });
    expect(toasts.at(-1)).toMatch(/needed to go to "scheduled"/);
    expect(status("j2")).toBe("new");
    await run("advance", { id: "j1", status: "scheduled" });
    expect(status("j1")).toBe("onsite");
    await run("advance", { id: "j1", status: "onsite" });
    expect(toasts.at(-1)).toMatch(/minutes/);
    expect(status("j1")).toBe("onsite");
  });
  it("refuses a second job for the same technician, day and slot, but lets a job keep its own", async () => {
    const { rt, run, toasts } = open(pkg);
    const draft = (j: O) => { rt.data = { ...rt.data, draft: { ...(rt.data.draft as O), j } }; };
    await run("newJob", { customer: "c2" });
    draft({ title: "Chair service", customer: "c2", tech: "Sam", date: "2026-12-14", slot: "AM" });
    await run("saveJob");
    expect(toasts.at(-1)).toBe("That technician is already booked in that slot");
    expect((rt.data.jobs as O[]).length).toBe(2);
    draft({ title: "Chair service", customer: "c2", tech: "Sam", date: "2026-12-14", slot: "PM" });
    await run("saveJob");
    expect((rt.data.jobs as O[]).length).toBe(3);
    await run("editJob", { id: "j1" }); // its own slot is not a clash
    await run("saveJob");
    expect(toasts.at(-1)).toBe("Job saved");
  });
  it("won't delete a customer who has jobs, and keeps an account ref as written", async () => {
    const { rt, run, toasts } = open(pkg);
    await run("askDelete", { id: "c1" });
    await run("doDelete");
    expect(toasts.at(-1)).toBe("Delete this customer's jobs first");
    expect((rt.data.customers as O[])[0].ref).toBe("00231");
  });
});

describe("the Side Quest starter", () => {
  const pkg = compile(JSON.parse(readFileSync("apps/side-quest.utopia.json", "utf8")));
  it("passes check() and lint() clean", () => { expect(check(pkg)).toEqual([]); expect(lint(pkg)).toEqual([]); });
  it("draws one quest a day from the deck, finishes it for someone, and keeps the board", async () => {
    const { rt, run, toasts } = open(pkg);
    const days = () => rt.data.days as O[], deck = (rt.data.deck as O[]).map((q) => q.text);
    await run("draw");
    expect(days()).toHaveLength(1);
    expect(deck).toContain(days()[0].quest);
    await run("draw");
    expect(toasts.at(-1)).toBe("Today's quest is already drawn");
    expect(days()).toHaveLength(1);
    await run("done");
    expect(toasts.at(-1)).toBe("Who did it? Add a name");
    rt.data = { ...rt.data, draft: { ...(rt.data.draft as O), who: "Ana", note: "Easy" } };
    await run("done");
    expect(days()[0]).toMatchObject({ done: true, who: "Ana", note: "Easy" });
    await run("redraw");
    expect(toasts.at(-1)).toBe("Nothing to redraw"); // a finished quest stays
  });
  it("grows the deck, and refuses a quest already in it", async () => {
    const { rt, run } = open(pkg);
    const n = (rt.data.deck as O[]).length;
    rt.data = { ...rt.data, draft: { ...(rt.data.draft as O), q: "Hum a tune on a call" } };
    await run("addQuest");
    expect((rt.data.deck as O[]).length).toBe(n + 1);
    rt.data = { ...rt.data, draft: { ...(rt.data.draft as O), q: "hum a TUNE on a call" } };
    await run("addQuest").catch(() => undefined);
    expect((rt.data.deck as O[]).length).toBe(n + 1);
  });
});

describe("the Group Plan starter", () => {
  const pkg = compile(JSON.parse(readFileSync("apps/group-plan.utopia.json", "utf8")));
  const as = (rt: { data: unknown }, who: string) => { rt.data = { ...(rt.data as O), draft: { ...((rt.data as O).draft as O), who } }; };
  it("passes check() and lint() clean", () => { expect(check(pkg)).toEqual([]); expect(lint(pkg)).toEqual([]); });
  it("counts each person once per option, takes a vote back, and never wipes the others", async () => {
    const { rt, run, toasts } = open(pkg);
    await run("vote", { id: "o1" });
    expect(toasts.at(-1)).toBe("Add your name first");
    as(rt, "Ana"); await run("vote", { id: "o1" });
    as(rt, "Ben"); await run("vote", { id: "o1" });
    expect((rt.data.votes as O[]).length).toBe(2);
    as(rt, "Ana"); await run("vote", { id: "o1" }).catch(() => undefined);
    expect((rt.data.votes as O[]).length).toBe(2); // the same person twice is refused
    await run("unvote", { id: "o2" });
    expect(toasts.at(-1)).toBe("You haven't said you can make it");
    expect((rt.data.votes as O[]).length).toBe(2);
    await run("unvote", { id: "o1" });
    expect((rt.data.votes as O[]).map((v) => v.who)).toEqual(["Ben"]);
  });
  it("chooses an option only once it has a day", async () => {
    const { rt, run, toasts } = open(pkg);
    await run("choose", { id: "o1" });
    expect((rt.data.options as O[]).find((o) => o.id === "o1")!.status).toBe("chosen");
    rt.data = { ...rt.data, options: [...(rt.data.options as O[]), { id: "o3", title: "Cinema", status: "open" }] };
    await run("choose", { id: "o3" });
    expect(toasts.at(-1)).toMatch(/date/);
  });
});
