// @vitest-environment jsdom
// The RichText and Sketch blocks (src/renderer/richtext.tsx) and their pure half (packages/blocks/richtext.ts): formatting, lists that carry on,
// tickable checklists, [[note links]] and backlinks, folders, sketches kept as text; then the Notes apps that use them.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
// react-native-svg is a plain View in tests (test/stubs/ui.tsx)
import { AppView } from "../src/renderer/AppView";
import { noteLink } from "../src/renderer/richtext";
import { utopiaFunctions } from "../packages/runtime/functions";
import { CATALOG_ID } from "../packages/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { format, linksTo, onNewline, parseSketch, segments, sketchText, toggleTask, wikiLinks, withLinks } from "../packages/blocks/richtext";
import { AppRuntime } from "../packages/runtime/runtime";

afterEach(cleanup);
const at = (n: number) => ({ start: n, end: n });

describe("format: the toolbar", () => {
  it("wraps a selection in bold, and the same button unwraps it", () => {
    const on = format("say hi now", { start: 4, end: 6 }, "bold");
    expect(on).toEqual({ text: "say **hi** now", sel: { start: 6, end: 8 } });
    expect(format(on.text, on.sel, "bold")).toEqual({ text: "say hi now", sel: { start: 4, end: 6 } });
  });
  it("with nothing selected puts the marks around the caret", () => {
    expect(format("ab", at(1), "italic")).toEqual({ text: "a**b", sel: at(2) });
    expect(format("x", at(1), "code").text).toBe("x``");
    expect(format("x", at(1), "strike").text).toBe("x~~~~");
  });
  it("italic inside bold adds a mark instead of eating the bold", () => {
    expect(format("**hi**", { start: 2, end: 4 }, "italic").text).toBe("***hi***");
  });
  it("headings and lists set every selected line, and clear when all have it", () => {
    expect(format("a\nb", { start: 0, end: 3 }, "check").text).toBe("- [ ] a\n- [ ] b");
    expect(format("- [ ] a\n- [x] b", { start: 0, end: 13 }, "check").text).toBe("a\nb");
    expect(format("a\nb\nc", { start: 0, end: 5 }, "number").text).toBe("1. a\n2. b\n3. c");
    expect(format("one\n# two", at(6), "h2").text).toBe("one\n## two"); // one heading swaps for another
    expect(format("## two", at(3), "h2").text).toBe("two");
    expect(format("- item", at(3), "quote").text).toBe("> item");
    expect(format("  - kid", at(5), "bullet").text).toBe("  kid"); // the indent stays
  });
  it("link and [[note link]] select the part to type next", () => {
    expect(format("go here", { start: 3, end: 7 }, "link")).toEqual({ text: "go [here](https://)", sel: { start: 10, end: 18 } });
    expect(format("see ", at(4), "wiki")).toEqual({ text: "see [[]]", sel: at(6) });
    expect(format("see Plan", { start: 4, end: 8 }, "wiki").text).toBe("see [[Plan]]");
  });
});

describe("lists carry on with Return", () => {
  it("adds the next marker: an unticked box, the next number, the same bullet", () => {
    expect(onNewline("- [x] milk", "- [x] milk\n", 11)).toEqual({ text: "- [x] milk\n- [ ] ", sel: at(17) });
    expect(onNewline("1. a", "1. a\n", 5)?.text).toBe("1. a\n2. ");
    expect(onNewline("  * a", "  * a\n", 6)?.text).toBe("  * a\n  * ");
  });
  it("Return on an empty item ends the list; plain lines and pastes are left alone", () => {
    expect(onNewline("- a\n- ", "- a\n- \n", 7)).toEqual({ text: "- a\n", sel: at(4) });
    expect(onNewline("plain", "plain\n", 6)).toBeNull();
    expect(onNewline("- a", "- a\nb\nc", 7)).toBeNull();
  });
});

describe("checklists in the text", () => {
  const t = "# Shop\n- [ ] milk\n  - [x] oat\nnote\n```\n- [ ] code\n```";
  it("splits Markdown from checklist lines (not inside code)", () => {
    expect(segments(t)).toEqual([
      { kind: "md", text: "# Shop" },
      { kind: "task", line: 1, done: false, text: "milk", depth: 0 },
      { kind: "task", line: 2, done: true, text: "oat", depth: 1 },
      { kind: "md", text: "note\n```\n- [ ] code\n```" },
    ]);
  });
  it("ticks one line and nothing else", () => {
    expect(toggleTask(t, 1).split("\n")[1]).toBe("- [x] milk");
    expect(toggleTask(t, 2).split("\n")[2]).toBe("  - [ ] oat");
    expect(toggleTask(t, 0)).toBe(t);
    expect(toggleTask(t, 99)).toBe(t);
  });
});

describe("links between notes", () => {
  const pages = [
    { id: "a", title: "Plan", body: "See [[Ideas]] and [[budget|the money]]." },
    { id: "b", title: "Ideas", body: "Back to [[plan]]. [[Ideas]] links itself." },
    { id: "c", title: "Budget", body: "nothing" },
  ];
  it("reads [[Title]] and [[Title|text]], each once", () => {
    expect(wikiLinks(pages[0].body)).toEqual(["Ideas", "budget"]);
    expect(wikiLinks("[[A]] [[A]] [[ ]]")).toEqual(["A"]);
    expect(withLinks("x [[My Plan]] [[b|shown]]")).toBe("x [My Plan](note:My%20Plan) [shown](note:b)");
  });
  it("backlinks are case-blind and can leave the note itself out", () => {
    expect(linksTo(pages, "Ideas").map((p) => p.id)).toEqual(["a", "b"]);
    expect(linksTo(pages, "Ideas", "body", "b").map((p) => p.id)).toEqual(["a"]);
    expect(linksTo(pages, "PLAN").map((p) => p.id)).toEqual(["b"]);
    expect(linksTo(pages, "").length).toBe(0);
    expect((utopiaFunctions.linksTo.run({ list: pages, title: "Budget" }, {} as never) as { id: string }[]).map((p) => p.id)).toEqual(["a"]);
  });
  it("a tapped [[link]] writes its title and runs the action; web links are left to open", () => {
    const node = { write: vi.fn(), dispatch: vi.fn() }, def = { link: { "@path": "/ui/link" }, linkAction: { event: { name: "go" } } };
    expect(noteLink(node, def, "note:My%20Plan")).toBe(true);
    expect(node.write).toHaveBeenCalledWith(def.link, "My Plan");
    expect(node.dispatch).toHaveBeenCalledWith(def.linkAction);
    expect(noteLink(node, def, "https://example.com")).toBe(false);
  });
});

describe("folders inside folders", () => {
  const rows = [{ folder: "Work/Projects/Q1" }, { folder: "Work" }, { folder: "Personal" }, { folder: "" }, { folder: "Workshop" }];
  it("lists every path and its parents as chips", () => {
    expect(utopiaFunctions.folders.run({ list: rows, all: "All" }, {} as never)).toEqual([
      { label: "All", value: "" }, { label: "Personal", value: "Personal" }, { label: "Work", value: "Work" },
      { label: "Work › Projects", value: "Work/Projects" }, { label: "Work › Projects › Q1", value: "Work/Projects/Q1" }, { label: "Workshop", value: "Workshop" },
    ]);
  });
  it("a folder holds what is inside it, not a folder that only starts the same", () => {
    const pick = (folder: string) => (utopiaFunctions.inFolder.run({ list: rows, folder }, {} as never) as { folder: string }[]).map((r) => r.folder);
    expect(pick("Work")).toEqual(["Work/Projects/Q1", "Work"]);
    expect(pick("Work/Projects")).toEqual(["Work/Projects/Q1"]);
    expect(pick("")).toHaveLength(5);
  });
});

describe("sketches are text", () => {
  it("round-trips strokes and drops what isn't a stroke", () => {
    const s = [{ color: "#e5484d", points: [[1.4, 2], [30, 40.6]] as [number, number][] }, { color: "#000000", points: [[5, 5]] as [number, number][] }];
    expect(sketchText(s)).toBe("#e5484d 1,2 30,41\n#000000 5,5");
    expect(parseSketch(sketchText(s))).toEqual([{ color: "#e5484d", points: [[1, 2], [30, 41]] }, { color: "#000000", points: [[5, 5]] }]);
    expect(parseSketch("red 1,2\n#fff x,y\nre-d 1,1\n\n")).toEqual([{ color: "red", points: [[1, 2]] }]);
  });
});

describe("RichText and Sketch on a screen", () => {
  const show = (components: object[], dataModel: object) => {
    const pkg = parsePackage({
      name: "T", description: "t", utopia: { v: 1, id: "t", actions: { tick: [{ set: "/ticked", to: true }], follow: [] } },
      messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { ticked: false, ...dataModel }, components: [{ id: "root", component: "Column", children: components.map((c) => (c as { id: string }).id) }, ...components] } }],
    });
    expect(check(pkg)).toEqual([]);
    const rt = new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined });
    render(<AppView runtime={rt} />);
    return rt;
  };
  it("view mode ticks a box in place and runs changeAction", async () => {
    const rt = show([{ id: "rt", component: "RichText", mode: "view", value: { "@path": "/body" }, changeAction: { event: { name: "tick" } } }], { body: "# Shop\n- [ ] milk\n- [x] eggs" });
    const box = screen.getByRole("checkbox", { name: "milk" });
    expect(box.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(box);
    expect(rt.data.body).toBe("# Shop\n- [x] milk\n- [x] eggs");
    await vi.waitFor(() => expect(rt.data.ticked).toBe(true));
  });
  it("the editor's toolbar formats the text, and Preview shows it as it reads", () => {
    const rt = show([{ id: "rt", component: "RichText", label: "Text", value: { "@path": "/body" } }], { body: "" });
    fireEvent.click(screen.getByRole("button", { name: "Checklist" }));
    expect(rt.data.body).toBe("- [ ] ");
    for (const n of ["Bold", "Italic", "Title", "Bulleted list", "Numbered list", "Quote", "Code", "Link", "Link to a note"]) expect(screen.getByRole("button", { name: n })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getByRole("checkbox")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bold" })).toBeNull();
  });
  it("Sketch shows its strokes, undoes the last one and clears; read-only with none shows nothing", () => {
    const rt = show([{ id: "sk", component: "Sketch", value: { "@path": "/s" } }, { id: "ro", component: "Sketch", readOnly: true, value: { "@path": "/none" } }], { s: "#000000 1,1 9,9\n#e5484d 5,5", none: "" });
    expect(screen.getByLabelText("Drawing, 2 strokes")).toBeTruthy();
    expect(screen.queryByLabelText("Drawing, 0 strokes")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(rt.data.s).toBe("#000000 1,1 9,9");
    fireEvent.click(screen.getByRole("button", { name: "Clear the drawing" }));
    expect(rt.data.s).toBe("");
  });
});

describe("the Notes apps", () => {
  const load = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
  it("both pass check()", () => {
    for (const f of ["notes", "notes-quick-pad"]) expect(check(load(f))).toEqual([]);
  });
  it("Notes: a [[link]] opens its page, the page lists its backlinks, and a missing one starts a new page", async () => {
    const rt = new AppRuntime(load("notes"), undefined, { save: () => undefined, native: async () => undefined, go: () => undefined } as never);
    const linkers = (rt.data.pages as { id: string; body: string }[]).filter((p) => p.body.includes("[[Launch plan]]")).map((p) => p.id);
    await rt.run([{ set: "/ui/link", to: "Launch plan" }], {});
    await rt.run(rt.pkg.utopia.actions!.open_link as never, {});
    expect((rt.data.ui as { open: string }).open).toBe("p1");
    expect((rt.data.view as { page_folder: string }).page_folder).toBe("📁 Work/Projects · ");
    expect(((rt.data.view as { backlinks: { id: string }[] }).backlinks).map((p) => p.id)).toEqual(linkers);
    await rt.run([{ set: "/ui/link", to: "Brand new idea" }], {});
    await rt.run(rt.pkg.utopia.actions!.open_link as never, {});
    expect((rt.data.pages as { title: string }[])[0].title).toBe("Brand new idea"); // a Notes page is a row now: a missing link adds it and opens it
    expect((rt.data.ui as { open: string }).open).toBe((rt.data.pages as { id: string }[])[0].id);
  });
  it("Notes: a folder chip shows that folder and the ones inside it", async () => {
    const rt = new AppRuntime(load("notes"), undefined, { save: () => undefined } as never);
    const all = (rt.data.view as { pinned: unknown[]; rest: unknown[] }), n = all.pinned.length + all.rest.length;
    expect(((rt.data.view as { folders: { value: string }[] }).folders).map((f) => f.value)).toEqual(["", "Journal", "Personal", "Personal/Recipes", "Personal/Travel", "Quick", "Work", "Work/Meetings", "Work/Projects"]);
    await rt.run([{ set: "/ui/folder", to: ["Work"] }], {});
    const v = rt.data.view as { pinned: { folder: string }[]; rest: { folder: string }[] };
    expect([...v.pinned, ...v.rest].map((p) => p.folder)).toEqual(["Work/Projects", "Work/Meetings"]);
    expect(n).toBeGreaterThan(1);
  });
  it("archive hides a note until the Archive switch is on; a copy is a new unpinned note", async () => {
    const rt = new AppRuntime(load("notes-quick-pad"), undefined, { save: () => undefined, native: async () => undefined } as never);
    const shown = () => { const v = rt.data.view as { pinned: { id: string }[]; rest: { id: string }[] }; return [...v.pinned, ...v.rest].map((n) => n.id); };
    const id = (rt.data.notes as { id: string }[])[0].id, n = shown().length;
    await rt.run([{ set: "/ui/open", to: id }], {});
    await rt.run(rt.pkg.utopia.actions!.archive as never, {});
    expect(shown()).not.toContain(id);
    await rt.run([{ set: "/ui/arch", to: true }], {});
    expect(shown()).toEqual([id]);
    await rt.run([{ set: "/ui/arch", to: false }], {});
    await rt.run(rt.pkg.utopia.actions!.duplicate as never, {});
    const copy = (rt.data.notes as { title: string; pinned: boolean; archived: boolean }[])[0];
    expect([copy.title.endsWith(" (copy)"), copy.pinned, copy.archived]).toEqual([true, false, false]);
    expect(shown()).toHaveLength(n);
    expect(utopiaFunctions.exclude.run({ list: [{ a: true }, { a: false }, {}], where: { a: true } }, {} as never)).toEqual([{ a: false }, {}]);
  });
  it("a saved view brings back its folder, tag and search", async () => {
    const rt = new AppRuntime(load("notes"), undefined, { save: () => undefined, native: async () => undefined } as never);
    await rt.run([{ set: "/ui/folder", to: ["Work"] }, { set: "/ui/q", to: "sync" }], {});
    await rt.run(rt.pkg.utopia.actions!.view_save as never, {});
    const v = (rt.data.views as { name: string; folder: string; q: string }[]).at(-1)!;
    expect(v).toMatchObject({ name: "🔎 Work “sync”", folder: "Work", q: "sync" });
    await rt.run([{ set: "/ui/folder", to: [""] }, { set: "/ui/q", to: "" }], {});
    await rt.run(rt.pkg.utopia.actions!.view_use as never, { q: v.q, tag: "", folder: v.folder });
    expect([(rt.data.ui as { q: string }).q, (rt.data.ui as { folder: string[] }).folder]).toEqual(["sync", ["Work"]]);
  });
  it("Quick Pad: ticking a box in the reading view saves it to the note", async () => {
    const rt = new AppRuntime(load("notes-quick-pad"), undefined, { save: () => undefined, native: async () => undefined } as never);
    const n = (rt.data.notes as { id: string; body: string }[])[0];
    await rt.run([{ set: "/ui/open", to: n.id }, { set: "/ui/body", to: "- [x] done" }], {});
    await rt.run(rt.pkg.utopia.actions!.tick as never, {});
    expect((rt.data.notes as { id: string; body: string }[]).find((x) => x.id === n.id)!.body).toBe("- [x] done");
  });
});
