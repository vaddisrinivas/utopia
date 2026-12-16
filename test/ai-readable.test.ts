// AI1 · AI-readable: llms.txt, a skill file per app, and apps.describe ("what can this app do").
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { describeApp, llmsTxt, skillFile } from "../packages/ai/readable";
import { parsePackage } from "../packages/runtime/package";

const habits = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const acts = Object.keys(habits.utopia.actions ?? {}).map((action) => ({ app: "habits", appName: "Habits", action, name: action, args: [{ name: "x", type: "text" as const }] }));

describe("AI-readable", () => {
  it("describes what an app holds and can do, flagging risky actions, and carries none of the person's data", () => {
    const c = describeApp(habits, acts);
    expect(c).toMatchObject({ id: "habits", name: "Habits" });
    expect(c.lists.find((l) => l.name === "habits")?.fields).toContain("name");
    expect(c.actions.find((a) => a.action === "delete")?.risky).toBe(true);
    expect(c.actions.find((a) => a.action === "check")?.risky).toBe(false);
  });
  it("a skill file per app and /llms.txt", () => {
    const c = describeApp(habits, acts), md = skillFile(c);
    expect(md).toMatch(/^---\nname: utopia-app-habits\ndescription: /);
    expect(md).toContain("`habits.check`");
    expect(md).toContain("needs the owner's tap");
    const t = llmsTxt({ name: "Utopia", base: "https://x.test/", summary: "Private apps.", apps: [{ id: "habits", name: "Habits", about: c.about }] });
    expect(t).toMatch(/^# Utopia\n\n> Private apps\./);
    expect(t).toContain("- [Habits](https://x.test/app/habits): ");
  });
});
