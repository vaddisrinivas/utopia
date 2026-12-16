// Feedback loop (ADR 0059): votes are an app's own data; the roadmap page is generated from them (static, no server); fast-fix runs the gate and never pushes or tags.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compile } from "../scripts/lib/catalog";
import { lint, parsePackage } from "../packages/runtime/package";
import { AppRuntime } from "../packages/runtime/runtime";
// @ts-expect-error tsx-only script path
import { roadmapHtml, tally } from "../scripts/roadmap-page.mts";

const file = JSON.parse(readFileSync("apps/feature-votes.utopia.json", "utf8"));

describe("feature votes app", () => {
  it("is a valid local-first app: data only, no server, no permissions", () => {
    const pkg = parsePackage(file);
    expect(lint(compile(file))).toEqual([]);
    expect(pkg.utopia.permissions ?? []).toEqual([]);
    expect(JSON.stringify(file)).not.toMatch(/https?:\/\/(?!apps\.thetechcruise|utopia\.dev)/);
    expect(file.utopia.data.shares).toEqual(["features", "ballots"]); // what sync carries like any other data
  });
  it("a vote adds a ballot, a suggestion adds a feature, and both tally", async () => {
    const rt = new AppRuntime(compile(file), undefined, { toast: () => {} });
    const act = (name: string, context = {}) => rt.onAction({ action: { name, surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context } } as never);
    const d = () => rt.data as { features: { title: string }[]; ballots: { title: string }[]; draft: { title: string } };
    await act("vote", { title: "Offline maps" });
    await act("vote", { title: "Offline maps" });
    rt.run([{ set: "/draft/title", to: "Dark calendar" } as never], {});
    await act("suggest");
    expect(rt.failures).toEqual([]);
    expect(d().ballots.map((b) => b.title)).toEqual(["Offline maps", "Offline maps"]);
    expect(d().features[0].title).toBe("Dark calendar");
    expect(d().draft.title).toBe("");
  });
});

describe("roadmap page", () => {
  const data = { features: [{ title: "A", status: "planned" }, { title: "<b>B</b>", status: "shipped", note: "done" }, { title: "C" }], ballots: [{ title: "C" }, { title: "C" }, { title: "A", n: 1 }, { title: "<b>B</b>" }] };
  it("orders by votes within a status and escapes everything", () => {
    expect(tally(data).map((r: { title: string; votes: number }) => [r.title, r.votes])).toEqual([["C", 2], ["<b>B</b>", 1], ["A", 1]]);
    const html = roadmapHtml(data);
    expect(html).toContain("&lt;b&gt;B&lt;/b&gt;");
    expect(html).not.toContain("<b>B</b>");
    expect(html).toMatch(/Planned[\s\S]*<strong>C<\/strong> <span class="v">2 votes[\s\S]*Shipped/);
    expect(html).not.toMatch(/<script|<link|src=/); // static: nothing loads, nothing runs
  });
  it("generates from the app's own data without publishing", () => {
    const out = join(mkdtempSync(join(tmpdir(), "road-")), "index.html");
    execFileSync("npx", ["tsx", "scripts/roadmap-page.mts", "", out], { encoding: "utf8" });
    const html = readFileSync(out, "utf8");
    expect(html).toContain("Offline maps");
    expect(html).toMatch(/0 votes/);
  });
});

describe("fast-fix", () => {
  const src = readFileSync("scripts/fast-fix.sh", "utf8");
  it("runs the existing gate as a dry run and has no push or tag command", () => {
    expect(src).toContain("scripts/mirror.sh master");
    const code = src.split("\n").filter((l) => !/^\s*(#|\[ \]|echo|for a in)/.test(l));
    expect(code.join("\n")).not.toMatch(/git (push|tag)|--push\b(?!\|)/);
  });
  it("prints the checklist, and refuses push and tag", () => {
    expect(execFileSync("scripts/fast-fix.sh", { env: { ...process.env, FAST_FIX_LIST: "1" }, encoding: "utf8" })).toMatch(/Weekly fast-fix checklist[\s\S]*OWNER: scripts\/mirror\.sh --push/);
    for (const a of ["--push", "tag"]) { const r = spawnSync("scripts/fast-fix.sh", [a], { encoding: "utf8" }); expect(r.status).toBe(2); expect(r.stderr).toContain("never pushes or tags"); }
  });
});
