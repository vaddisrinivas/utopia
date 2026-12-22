// IOS1 (ADR 0097): expo-widgets 58 writes `DisplayRepresentation(title: <value.name>)` for each enum value; a value with `title` instead of `name` became `title: undefined` and broke the iOS widget target.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Param = { type: string; title?: string; values?: { value: string; name?: string }[] };
const app = JSON.parse(readFileSync(new URL("../app.json", import.meta.url), "utf8"));
const widgets: { name: string; ios?: { configuration?: { title?: string; parameters?: Record<string, Param> } } }[] = app.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === "expo-widgets")[1].widgets;

describe("expo-widgets iOS config", () => {
  it("every enum parameter and value has a non-empty string title/name", () => {
    let slots = 0;
    for (const w of widgets) {
      const c = w.ios?.configuration;
      if (!c) continue;
      expect(typeof c.title === "string" && c.title.length > 0, `${w.name} configuration title`).toBe(true);
      for (const [k, p] of Object.entries(c.parameters ?? {})) {
        expect(typeof p.title === "string" && p.title.length > 0, `${w.name}.${k} title`).toBe(true);
        for (const v of p.values ?? []) {
          slots++;
          expect(typeof v.name === "string" && v.name.length > 0, `${w.name}.${k}.${v.value} name`).toBe(true);
        }
      }
    }
    expect(slots).toBeGreaterThanOrEqual(9);
  });
});
