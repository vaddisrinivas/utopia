// @vitest-environment jsdom
// DX2 (ADR 0077): YAML is the default app format and short form builds an app in ~50 lines.
// Acceptance: three short apps expand, pass utopia-check and survive every button; YAML is what is saved, shared and checked, with line-accurate errors that say the fix; the converter is re-runnable.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { check, parsePackage } from "@utopia/runtime/package";
import { appYaml, parseText } from "@utopia/blocks/yaml";
import { expand, fullApp, infer, isShort } from "@utopia/blocks/shortForm";
import { walk } from "./walkApp";

type J = Record<string, any>;
const EXAMPLES = ["habits", "kirana-khata", "tuition-fees"], file = (id: string) => `templates/short/${id}.utopia.yaml`;
const read = (id: string) => parseText(readFileSync(file(id), "utf8")) as J;
const checkCli = (...a: string[]) => spawnSync("npx", ["tsx", "packages/tools/bin/utopia-check.mts", ...a], { encoding: "utf8" });

describe("short form: three real apps in at most 60 lines of YAML each", () => {
  for (const id of EXAMPLES) {
    it(`${id}: short, expands, passes utopia-check, every button works`, async () => {
      expect(readFileSync(file(id), "utf8").trimEnd().split("\n").length).toBeLessThanOrEqual(60);
      expect(isShort(read(id))).toBe(true);
      const app = expand(read(id));
      expect(check(app)).toEqual([]);
      const out = checkCli(file(id));
      expect(out.stdout, out.stderr).toMatch(/: ok/);
      expect(out.status).toBe(0);
      expect(await walk(parsePackage(app))).toBeGreaterThan(10);
    }, 60_000);
  }
});

describe("the defaults fill in what every app repeats", () => {
  const app = expand(read("kirana-khata")) as J, text = JSON.stringify(app);
  it("screens, add/edit forms, search, undo, export, empty states", () => {
    const ids = app.messages.map((m: J) => m.createSurface.surfaceId);
    expect(ids).toEqual(expect.arrayContaining(["home", "add_customers", "edit_customers", "add_sales", "edit_sales"]));
    for (const a of ["undo_customers", "export_customers", "save_sales", "remove_sales", "act_mark_paid", "act_settle"]) expect(app.utopia.actions[a], a).toBeTruthy();
    expect(text).toContain("Search customers");
    expect(text).toContain("No customers yet");
  });
  it("labels come from field names, and every button and input has an accessible label", () => {
    expect(text).toContain('"label":"Last visit"');
    const cs: J[] = app.messages.flatMap((m: J) => m.createSurface.components);
    expect(cs.filter((c) => c.component === "Button" && !c["@accessibility"])).toEqual([]);
    expect(cs.filter((c) => c.component === "TextField" && !c["@accessibility"])).toEqual([]);
  });
  it("money is rupees with lakh/crore grouping by default", () => {
    expect(text).toContain("Balance (₹)");
    const one = expand({ name: "Fees", lists: { fees: { fields: { student: "text", amount: "money" } } } }) as J, sum = one.utopia.data.computed["/view/fees/sum"];
    expect(sum["@call"]).toBe("moneyFormat");
    expect(sum.args).toMatchObject({ currency: "INR", locale: "en-IN" });
    expect(new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(12345678)).toBe("₹1,23,45,678");
  });
  it("types are inferred where obvious", () => {
    expect([infer("due"), infer("amount"), infer("is_open"), infer("phone"), infer("notes"), infer("streak"), infer("x", ["a"]), infer("x", true), infer("name")]).toEqual(["date", "money", "check", "phone", "longtext", "number", "select", "check", "text"]);
  });
  it("a word inside another word says nothing about the type", () => {
    const of = (...keys: string[]) => keys.map((k) => infer(k));
    expect(of("message", "page", "image", "village", "account", "parent", "current", "feedback", "issue", "island", "isbn", "hashtag")).toEqual(Array(12).fill("text"));
    expect(of("age", "head_count", "daysLeft", "unit_price", "rent", "lateFees", "is_open", "hasPaid")).toEqual(["number", "number", "number", "money", "money", "money", "check", "check"]);
  });
  it("an alert says its count where {n} stands, each time, and not at all without it", () => {
    const said = (text: string) => {
      const a = expand({ name: "Stock", lists: { items: { fields: { item: "text", low: "check" } } }, alerts: { low: { list: "items", where: { low: true }, text } } }) as J, found: unknown[][] = [];
      JSON.stringify(a.utopia, (_k, v) => { if (v?.name === "notify") found.push(v.args.title.args.values); return v; });
      return found[0]!.map((x) => (typeof x === "string" ? x : 3)).join("");
    };
    expect([said("Restock today"), said("{n} low, {n} to buy"), said("Low: {n}")]).toEqual(["Restock today", "3 low, 3 to buy", "Low: 3"]);
  });
  it("long form overrides any part", () => {
    const o = expand({ ...read("habits"), long: { name: "Mine", utopia: { color: "#000000", actions: { extra: [{ op: "toast", message: "hi" }] } } } }) as J;
    expect(o.name).toBe("Mine");
    expect(o.utopia.color).toBe("#000000");
    expect(o.utopia.actions.extra).toBeTruthy();
    expect(o.utopia.actions.save_habits).toBeTruthy(); // the rest stays
  });
  it("defaults: false gives the plain Workspace template", () => {
    const o = expand({ ...read("habits"), defaults: false }) as J;
    expect(JSON.stringify(o)).not.toContain("Search habits");
  });
});

describe("YAML is the default; JSON is still read", () => {
  const json = JSON.parse(readFileSync("apps/client-jobs.utopia.json", "utf8"));
  it("a saved/shared/exported app is YAML with a header comment and reads back to the same data", () => {
    const y = appYaml(json);
    expect(y.startsWith("# ")).toBe(true);
    expect(y).not.toMatch(/^\s*[{[]/);
    expect(parseText(y)).toEqual(json);
    expect(parseText(JSON.stringify(json))).toEqual(json); // JSON still read
    expect(fullApp(json)).toBe(json); // a full app is untouched
  });
  it("utopia-check reads YAML of a full app, and JSON as before", () => {
    const dir = mkdtempSync(join(tmpdir(), "dx2-")), f = join(dir, "jobs.utopia.yaml");
    writeFileSync(f, appYaml(json));
    expect(checkCli(f).stdout).toMatch(/: ok/);
    expect(checkCli("apps/client-jobs.utopia.json").stdout).toMatch(/: ok/);
  }, 60_000);
});

describe("the converter", () => {
  it("is re-runnable and lossless: every JSON app reads back from its YAML (--count writes nothing)", () => {
    const out = execFileSync("npx", ["tsx", "scripts/to-yaml.mts", "--count"], { encoding: "utf8" });
    expect(out).toMatch(/\d+ apps -> YAML; \d+ apps round-trip through expand\(\) as short form/);
    expect(out).toContain("0 lossy");
  }, 120_000);
});
