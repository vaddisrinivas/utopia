import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// "go" and "back" are built-in navigation names: a system app that defines them as actions fails validation and shows "Something went wrong".
describe("system apps avoid reserved action names", () => {
  for (const f of readdirSync("apps/system").filter((n) => n.endsWith(".utopia.json"))) {
    it(f, () => {
      const app = JSON.parse(readFileSync(`apps/system/${f}`, "utf8"));
      const actions = Object.keys(app.utopia?.actions ?? app.actions ?? {});
      expect(actions).not.toContain("go");
      expect(actions).not.toContain("back");
    });
  }
});
