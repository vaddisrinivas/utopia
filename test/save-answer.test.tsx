// @vitest-environment jsdom
// Chat answers: "Make this an app" builds the idea and the Create route; "Save as a note" lists only allowed apps' lists that take text and drops into the chosen one.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "../src/utopia/package";

const mem = vi.hoisted(() => ({ apps: new Map<string, unknown>(), data: new Map<string, unknown>(), allowed: new Set<string>() }));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("../src/utopia/device", () => ({
  library: { get: (id: string) => mem.apps.get(id) ?? null, all: () => [...mem.apps.values()], data: (id: string) => mem.data.get(id), save: (id: string, d: unknown) => void mem.data.set(id, d), granted: (id: string) => mem.allowed.has(id), usage: () => ({}), note: () => undefined },
  native: async () => undefined,
}));
const { ideaOf, createRoute, noteTargets, SaveTo } = await import("../src/shell/saveAnswer");
const { Toasts } = await import("../src/renderer/ui");
const { router } = await import("expo-router");

type Row = Record<string, unknown>;
const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const install = (p: UtopiaPackage, allowed = true) => (mem.apps.set(p.utopia.id, p), allowed && mem.allowed.add(p.utopia.id));
const top = (id: string, key: string) => (mem.data.get(id) as Record<string, Row[]>)[key][0];
const withAccepts = (p: UtopiaPackage, accepts: Record<string, Row>) => ({ ...p, utopia: { ...p.utopia, accepts } }) as UtopiaPackage;

beforeEach(() => {
  mem.apps.clear();
  mem.data.clear();
  mem.allowed.clear();
  const ls = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) } });
});
afterEach(cleanup);

describe("Make this an app", () => {
  it("starts Create with the question and the answer", () => {
    const r = createRoute("How much did I spend?", "  You spent 40.  ");
    expect(r.pathname).toBe("/create");
    expect(r.params.d).toBe(ideaOf("How much did I spend?", "You spent 40."));
    expect(r.params.d).toContain("I asked: How much did I spend?");
    expect(r.params.d).toContain("The answer: You spent 40.");
  });
  it("stays short enough for a route param", () => expect(ideaOf("q", "x".repeat(5000)).length).toBe(1500));
});

describe("Save as a note", () => {
  it("offers only allowed apps, declared text lists first", () => {
    const idea = withAccepts(load("idea-inbox"), { ideas: { text: "idea", url: "detail" } });
    install(idea);
    install(withAccepts(load("todo-inbox-zero"), {})); // declares nothing here, whatever the catalog app says
    install(load("readlater-link-stash"), false);
    const t = noteTargets("an answer");
    expect(t.map((x) => x.app.utopia.id)).not.toContain("readlater-link-stash");
    expect(t[0]).toMatchObject({ key: "ideas" });
    expect(t[0].app.utopia.id).toBe("idea-inbox");
  });
  it("skips lists that only take a file", () => {
    install(withAccepts(load("idea-inbox"), { ideas: { file: "detail" } }));
    expect(noteTargets("x")).toEqual([]);
  });
  it("drops into the chosen list, in the declared field, and says where", async () => {
    install(withAccepts(load("idea-inbox"), { ideas: { text: "detail" } }));
    const done = vi.fn();
    render(<><SaveTo text="Spend less on coffee" onDone={done} /><Toasts /></>);
    fireEvent.click(screen.getByLabelText("Save to Idea Inbox ideas"));
    expect(top("idea-inbox", "ideas")).toMatchObject({ detail: "Spend less on coffee" });
    expect(done).toHaveBeenCalled();
    expect(await screen.findByText("Saved to Idea Inbox")).toBeTruthy();
  });
  it("guesses the text field when the list declares nothing", () => {
    install(withAccepts(load("todo-inbox-zero"), {}));
    render(<SaveTo text="Call the garage" onDone={() => undefined} />);
    fireEvent.click(screen.getByLabelText("Save to Task Inbox tasks"));
    expect(top("todo-inbox-zero", "tasks")).toMatchObject({ title: "Call the garage" });
  });
  it("says plainly when nothing can take text, and offers Discover", () => {
    render(<SaveTo text="x" onDone={() => undefined} />);
    expect(screen.getByText(/None of your apps can keep a note yet/)).toBeTruthy();
    act(() => void fireEvent.click(screen.getByText("Open Discover")));
    expect(router.push).toHaveBeenCalledWith("/discover");
  });
});
