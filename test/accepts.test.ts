// `accepts`: a list names the fields that take a shared or sent thing; drop() and workflows use them instead of guessing.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import mappings from "./fixtures/accepts.json";
import { forge } from "@utopia/ai/forge";
import { drop, dropTargets } from "@utopia/device/home";
import { runFlows, testFlow } from "@utopia/runner/flows";
import { acceptsOf, initialData, lint, type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";

const mem = vi.hoisted(() => ({ apps: new Map<string, unknown>(), data: new Map<string, unknown>() }));
vi.mock("@utopia/device/device", async () => { const { changeIn } = await import("@utopia/util/libraryPort"); return {
  library: { change(id: string, e: never, s?: never) { return changeIn(this as never, id, e, s); }, get: (id: string) => mem.apps.get(id) ?? null, all: () => [...mem.apps.values()], data: (id: string) => mem.data.get(id), save: (id: string, d: unknown) => void mem.data.set(id, d), flows: () => true, note: () => undefined },
  native: async () => undefined,
}; });
type Row = Record<string, unknown>;
const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
/** A catalog app with its mapping from the fixture, or with none (the catalog apps declare them now, so the guess needs them taken out). */
const app = (id: keyof typeof mappings, declared = true) => { const p = load(id); return { ...p, utopia: { ...p.utopia, accepts: declared ? mappings[id] : undefined } }; };
const install = (...ps: UtopiaPackage[]) => ps.forEach((p) => mem.apps.set(p.utopia.id, p));
const top = (id: string, key: string) => (mem.data.get(id) as Record<string, Row[]>)[key][0];
const make = (dataModel: Row, utopia: Row = {}) =>
  ({ name: "F", description: "", utopia: { v: 1, id: "f", ...utopia }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel, components: [{ id: "root", component: "Text", text: "x" }] } }] }) as unknown as UtopiaPackage;
const today = () => new Date().toLocaleDateString("en-CA");

beforeEach(() => {
  mem.apps.clear();
  mem.data.clear();
  const ls = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) } });
});

describe("accepts in the file format", () => {
  it("lints clean when it names real lists and fields; anything else is a warning with the nearest name, never an install error", () => {
    const links = [{ id: "1", title: "A", url: "https://example.com/a" }];
    expect(lint(make({ links, notes: [] }, { sample: ["links"], lists: { notes: { title: "text", body: "longtext" } }, accepts: { links: { text: "title", url: "url" }, notes: { text: "body" } } }))).toEqual([]);
    const bad = make({ links, later: [] }, { sample: ["links"], accepts: { link: { text: "title" }, links: { text: "titel", colour: "red", url: 3, date: "url" }, later: { text: "anything" } } });
    expect(lint(bad)).toEqual([
      'accepts link: no list "link" in lists or the starting data; did you mean links?',
      'accepts links: text is "titel", which links doesn\'t have; did you mean title?',
      'accepts links: unknown role "colour"; use text, url, file, date',
      "accepts links: url must name a field",
    ]); // "later" is empty and undeclared: no shape to check its field against
    expect(check(bad)).toEqual([]);
    expect(acceptsOf(bad, "links")).toEqual({ text: "titel", date: "url" }); // roles this Utopia doesn't know are left out
    expect([acceptsOf(bad, "nope"), acceptsOf(make({}, { accepts: "x" }), "links")]).toEqual([undefined, undefined]);
    expect(lint(make({}, { accepts: ["links"] }))).toEqual(['accepts: must look like {"<list key>": {"text": "<field>", "url": "<field>", "file": "<field>", "date": "<field>"}}']);
  });

  it("the fixture's mappings fit the catalog apps they're meant for, which declare them", () => {
    expect(Object.keys(mappings).flatMap((id) => lint(app(id as keyof typeof mappings)).filter((w) => w.startsWith("accepts")).map((w) => `${id}: ${w}`))).toEqual([]);
    for (const id of Object.keys(mappings)) expect(load(id).utopia.accepts, `${id} declares them`).toEqual(mappings[id as keyof typeof mappings]);
  });

  it("forge declares it for a list or checklist, and for any list with a link field; a spec's own wins", () => {
    const spec: Parameters<typeof forge>[0] = { id: "saved-reads", name: "Saved Reads", icon: "📑", color: "#3366aa", desc: "Things to read.", item: "read", items: "reads",
      fields: [{ key: "title", label: "Title", type: "text" }, { key: "link", label: "Link", type: "text" }, { key: "added", label: "Added", type: "date" }, { key: "done", label: "Read", type: "bool" }],
      seed: [{ title: "An essay", link: "https://example.com/e", added: "2026-12-01", done: false }] };
    const a = forge(spec) as unknown as UtopiaPackage;
    expect(a.utopia.accepts).toEqual({ reads: { text: "title", url: "link", date: "added" } });
    expect(lint(a)).toEqual([]);
    expect(forge({ ...spec, accepts: { text: "link" } }).utopia.accepts).toEqual({ reads: { text: "link" } });
    const log = forge({ ...spec, kind: "log", fields: [...spec.fields.filter((f) => f.key !== "link"), { key: "mins", label: "Minutes", type: "number" }], seed: [{ title: "x", added: "2026-12-01", done: false, mins: 5 }] });
    expect(log.utopia).not.toHaveProperty("accepts");
  });
});

describe("drop() uses the declared fields, and guesses only without them", () => {
  it("a declared link field wins over appending the link to the title", () => {
    install(app("idea-inbox", false));
    drop(app("idea-inbox", false), "ideas", { text: "Bike rack", url: "https://example.com/r" });
    expect(top("idea-inbox", "ideas")).toMatchObject({ idea: "Bike rack https://example.com/r", detail: "" }); // the guess: no field named like a link
    drop(app("idea-inbox"), "ideas", { text: "Bike rack", url: "https://example.com/r" });
    expect(top("idea-inbox", "ideas")).toMatchObject({ idea: "Bike rack", detail: "https://example.com/r", tried: false });
  });

  it("an empty list still gets its own fields, a bare link included, and today in its date field", () => {
    mem.data.set("readlater-link-stash", { links: [] });
    drop(app("readlater-link-stash", false), "links", { url: "https://example.com/x" });
    expect(top("readlater-link-stash", "links")).toEqual({ id: expect.any(String), text: "https://example.com/x" }); // nothing to copy: made-up field names
    mem.data.set("readlater-link-stash", { links: [] });
    drop(app("readlater-link-stash"), "links", { url: "https://example.com/x" });
    expect(top("readlater-link-stash", "links")).toEqual({ id: expect.any(String), title: "https://example.com/x", url: "https://example.com/x" });
    mem.data.set("todo-inbox-zero", { tasks: [] });
    drop(app("todo-inbox-zero"), "tasks", { text: "Call the garage" });
    expect(top("todo-inbox-zero", "tasks")).toEqual({ id: expect.any(String), title: "Call the garage", due: today() });
  });

  it("a shared file goes in the declared field, not one guessed from its name", () => {
    const snaps = (accepts?: Row) => make({ snaps: [{ id: "1", caption: "Dusk", shot: "https://example.com/a.png" }] }, accepts ? { accepts: { snaps: accepts } } : {});
    drop(snaps(), "snaps", { name: "b.png", file: "file:///b.png" });
    expect(top("f", "snaps")).toMatchObject({ caption: "b.png", image: "file:///b.png", shot: "" });
    mem.data.delete("f");
    drop(snaps({ text: "caption", file: "shot" }), "snaps", { name: "b.png", file: "file:///b.png" });
    expect(top("f", "snaps")).toEqual({ id: expect.any(String), caption: "b.png", shot: "file:///b.png" });
  });

  it("the share screen offers accepting lists first, those taking a shared link before the rest, then by last use", () => {
    const plain = app("idea-inbox", false), stash = app("readlater-link-stash"), quotes = app("book-quotes"), todo = app("todo-inbox-zero");
    const used: Record<string, number> = { "idea-inbox": 4, "todo-inbox-zero": 3, "book-quotes": 2, "readlater-link-stash": 1 };
    const order = (s: object) => dropTargets([plain, stash, quotes, todo], s, (id) => used[id]).map((t) => `${t.app.utopia.id}/${t.key}`);
    expect(order({ url: "https://example.com" })).toEqual(["book-quotes/quotes", "readlater-link-stash/links", "todo-inbox-zero/tasks", "idea-inbox/ideas"]);
    expect(order({ text: "hello" })).toEqual(["todo-inbox-zero/tasks", "book-quotes/quotes", "readlater-link-stash/links", "idea-inbox/ideas"]);
    expect(dropTargets([plain]).map((t) => t.key)).toEqual(["ideas"]);
  });
});

describe("workflows use the declared fields when a rule has no item template", () => {
  const rule = { id: "r1", name: "Link → idea", on: "readlater-link-stash/links", then: "idea-inbox/ideas" };
  const newLink = (stash: UtopiaPackage) => {
    const before = initialData(stash), after = { ...before, links: [...(before.links as Row[]), { id: "n1", title: "An essay", url: "https://example.com/e" }] };
    mem.data.set("workflows", { flows: [rule] });
    runFlows("readlater-link-stash", before, after as never);
  };
  it("guesses a text field without them", () => {
    install(app("readlater-link-stash", false), app("idea-inbox", false));
    newLink(app("readlater-link-stash", false));
    expect((mem.data.get("idea-inbox") as { ideas: Row[] }).ideas.at(-1)).toMatchObject({ id: expect.any(String), text: "An essay" });
  });
  it("shapes the new row like the list's own items: unset yes/no fields false, numbers as numbers", () => {
    install(app("readlater-link-stash"), make({ todo: [{ id: "a", title: "Old", done: true, points: 3, note: "x" }] }, { id: "f", accepts: { todo: { text: "title" } } }));
    mem.data.set("workflows", { flows: [{ id: "r2", on: "readlater-link-stash/links", then: "f/todo", item: { title: "{title}", points: "5" } }] });
    const before = initialData(app("readlater-link-stash"));
    runFlows("readlater-link-stash", before, { ...before, links: [...(before.links as Row[]), { id: "n2", title: "Read this", url: "https://example.com/r" }] } as never);
    expect((mem.data.get("f") as { todo: Row[] }).todo.at(-1)).toEqual({ id: expect.any(String), title: "Read this", done: false, points: 5, note: "" });
  });
  it("maps each role from the source's declared field to the target's, in the dry run too", () => {
    install(app("readlater-link-stash"), app("idea-inbox"));
    mem.data.set("readlater-link-stash", { links: [{ id: "a", title: "Old", url: "https://example.com/o" }] });
    expect(testFlow(rule)).toEqual({ ok: true, text: "Would add to Idea Inbox: Old · https://example.com/o" });
    newLink(app("readlater-link-stash"));
    expect((mem.data.get("idea-inbox") as { ideas: Row[] }).ideas.at(-1)).toMatchObject({ id: expect.any(String), idea: "An essay", detail: "https://example.com/e" });
  });
});
