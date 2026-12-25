// @no-shell
import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));

const open = (id: string) => new AppRuntime(parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))), undefined, {});
const text = (id: string) => readFileSync(`apps/${id}.utopia.json`, "utf8");

describe("app fixes", () => {
  it("Notes offers the blank page only when there are no notes", () => {
    const rt = open("notes");
    expect(rt.read("/view/s/count")).toBeGreaterThan(0);
    expect(rt.read("/view/blank")).toEqual([]);
    rt.write("/pages", []);
    expect(rt.read("/view/blank")).toEqual([{}]);
  });
  it.each(["party-caption-battle", "quest-museum"])("%s joins the player names it prints", (id) => {
    expect(text(id)).not.toMatch(/(waiting for|Team:) \$\{\/view\/s\//);
  });
  it.each(["fitness-pro", "fitness-simple"])("%s has no Start that only says it started", (id) => {
    expect(text(id)).not.toContain("Workout started");
  });
  it("no app puts a heading mark inside a button", () => {
    const bad: string[] = [];
    const marked = (t: unknown): boolean => (typeof t === "string" ? /^#+ /.test(t) : !!t && typeof t === "object" && Object.values(t).some(marked));
    for (const f of readdirSync("apps").filter((x) => x.endsWith(".utopia.json"))) {
      const walk = (o: unknown): void => {
        if (!o || typeof o !== "object") return;
        const list = (o as { components?: Record<string, unknown>[] }).components;
        if (Array.isArray(list)) for (const c of list) if (c.component === "Button" && marked(list.find((w) => w.id === c.child && w.component === "Text")?.text)) bad.push(`${f}: ${String(c.id)}`);
        Object.values(o).forEach(walk);
      };
      walk(JSON.parse(readFileSync(`apps/${f}`, "utf8")));
    }
    expect(bad).toEqual([]);
  });
});
