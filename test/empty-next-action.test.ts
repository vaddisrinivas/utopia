import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Every empty state on these six system screens carries a button that leads somewhere.
const SCREENS: Record<string, string> = {
  history: "emptyGo",
  requests: "emptyGo",
  privacy: "emptyGo",
  inbox: "emptyGo",
  applist: "noneGo",
  sections: "noneGo",
};

describe("empty states give a next action", () => {
  for (const [name, id] of Object.entries(SCREENS)) {
    it(`${name} has a button in its empty state`, () => {
      const app = JSON.parse(readFileSync(`apps/system/${name}.utopia.json`, "utf8"));
      const comps: { id: string; component: string; action?: { event?: { name: string } } }[] = [];
      const walk = (v: unknown): void => {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === "object") {
          const o = v as Record<string, unknown>;
          if (typeof o.id === "string" && typeof o.component === "string") comps.push(o as never);
          Object.values(o).forEach(walk);
        }
      };
      walk(app);
      const btn = comps.find((c) => c.id === id);
      expect(btn?.component).toBe("Button");
      const ev = btn?.action?.event?.name as string;
      expect(app.utopia.actions[ev]).toBeDefined();
    });
  }
});
