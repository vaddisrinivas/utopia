// Repository health: the CI workflows parse and pin their Actions, the ADRs carry a status, and Node is named one way everywhere.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const read = (f: string) => readFileSync(f, "utf8");
const WF = readdirSync(".github/workflows").filter((f) => f.endsWith(".yml"));
const flat = (o: unknown): unknown[] => (o && typeof o === "object" ? [o, ...Object.values(o).flatMap(flat)] : []);

describe("workflows", () => {
  it("there are workflows", () => expect(WF.length).toBeGreaterThan(5));
  for (const f of WF) {
    const text = read(`.github/workflows/${f}`);
    const doc = parse(text) as { permissions?: unknown; jobs?: Record<string, unknown> }; // a colon in a plain `run:` line fails here
    it(`${f} parses and declares its token permissions`, () => {
      expect(doc.jobs).toBeTruthy();
      expect(doc.permissions, "top-level permissions (least privilege)").toBeTruthy();
    });
    it(`${f} pins every Action by commit SHA with its tag in a comment`, () => {
      for (const l of text.split("\n")) {
        const m = /^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/.exec(l);
        if (!m || m[1].startsWith("./")) continue;
        expect(m[1], l).toMatch(/@[0-9a-f]{40}$/);
        expect(m[2], l).toMatch(/#\s*v\d/);
      }
    });
    it(`${f} runs untrusted PR text only through env`, () => {
      for (const o of flat(doc)) {
        const run = (o as { run?: unknown }).run;
        if (typeof run === "string") expect(run, "github.event.pull_request.title/body/head_ref in a run: line").not.toMatch(/\$\{\{\s*github\.(event\.(pull_request\.(title|body|head\.ref)|issue\.(title|body)|comment\.body)|head_ref)/);
      }
    });
  }
  it("Renovate keeps the pins fresh and automerges only the safe classes", () => {
    const r = parse(read("renovate.json")) as { extends: string[]; packageRules: { automerge?: boolean; matchUpdateTypes?: string[] }[] };
    expect(r.extends).toContain("helpers:pinGitHubActionDigests");
    for (const rule of r.packageRules) if (rule.automerge) expect(rule.matchUpdateTypes).not.toContain("major");
  });
});

describe("Node", () => {
  const major = (v: string) => /\d+/.exec(v)![0];
  it(".nvmrc, engines and every workflow's default agree", () => {
    const nvm = major(read(".nvmrc"));
    expect(JSON.parse(read("package.json")).engines.node).toContain(`>=${nvm}`);
    for (const f of ["ci.yml", "release.yml", "pages.yml"]) expect(read(`.github/workflows/${f}`)).toMatch(new RegExp(`node-version: ${nvm}\\b`));
  });
});

describe("decision records", () => {
  const ADR = readdirSync("docs/decisions").filter((f) => /^\d{4}-.+\.md$/.test(f)).sort();
  const index = read("docs/decisions/index.md");
  it("numbers are unique and rise (lanes reserve their own, so gaps are allowed)", () => { const n = ADR.map((f) => +f.slice(0, 4)); expect(n).toEqual([...new Set(n)].sort((a, b) => a - b)); });
  for (const f of ADR) {
    it(`${f}: a title with its number, a Status and a row in the index`, () => {
      const t = read(`docs/decisions/${f}`);
      expect(t.split("\n")[0]).toMatch(new RegExp(`^# ADR ${f.slice(0, 4)}: .+`));
      expect(/^- Status: (Proposed|Accepted|Deferred|Deprecated|Rejected|Superseded by \d{4})\b/m.test(t), "- Status: Proposed | Accepted | Deferred | Deprecated | Rejected | Superseded by NNNN").toBe(true);
      expect(index).toContain(f);
    });
  }
});

describe("budgets", () => {
  it("the size baseline is committed", () => {
    expect(existsSync("scripts/budget.json")).toBe(true);
    expect(Object.keys(JSON.parse(read("scripts/budget.json")))).toEqual(expect.arrayContaining(["growth", "webEntryGzipKB", "toolFamilyGzipKB", "toolFamilyLoadMs"]));
  });
});

describe("hardening flags", () => {
  const app = JSON.parse(read("app.json")).expo;
  const props = app.plugins.find((p: unknown) => Array.isArray(p) && p[0] === "expo-build-properties")[1].android;
  it("Android release builds are minified and shrunk, with cleartext traffic off", () => {
    expect(props).toMatchObject({ usesCleartextTraffic: false, enableMinifyInReleaseBuilds: true, enableShrinkResourcesInReleaseBuilds: true });
  });
  it("the Mac app is hardened: no debugging, JIT, unsigned-memory or library-validation exceptions", () => {
    const ent = read("desktop/mac/Utopia.entitlements");
    for (const k of ["get-task-allow", "disable-library-validation", "allow-jit", "allow-unsigned-executable-memory", "disable-executable-page-protection", "allow-dyld-environment-variables"]) expect(ent).not.toContain(k);
    const mac = read("scripts/mac.sh");
    expect(mac).toMatch(/codesign --force --options runtime --timestamp --entitlements/);
    expect(mac).toMatch(/strip -x/);
  });
  it("the release scan runs on the web build, the Pages deploy, the Mac app and the published files", () => {
    for (const f of ["ci.yml", "pages.yml", "release.yml"]) expect(read(`.github/workflows/${f}`)).toContain("scripts/scan-release.sh");
    expect(read(".github/workflows/release.yml").match(/scan-release\.sh/g)!.length).toBeGreaterThanOrEqual(2);
  });
  it("security scans block: none of the security workflows may continue on error", () => {
    for (const f of ["codeql.yml", "security.yml", "scorecard.yml", "workflow-lint.yml"]) expect(read(`.github/workflows/${f}`), f).not.toMatch(/continue-on-error:\s*true/);
    expect(read(".github/workflows/ci.yml")).toMatch(/\s+run: npm audit --audit-level=high\n/);
  });
  it("release jobs run on hardened runners, hold the signing secrets in the `release` environment, and cache nothing", () => {
    const rel = read(".github/workflows/release.yml");
    expect(rel).toMatch(/step-security\/harden-runner@[0-9a-f]{40}/);
    expect(rel).toMatch(/environment: release/);
    expect(rel).not.toMatch(/cache: npm/);
  });
  it("every checkout drops its token", () => {
    for (const f of WF) for (const s of Object.values((parse(read(`.github/workflows/${f}`)).jobs ?? {}) as Record<string, { steps?: { uses?: string; with?: Record<string, unknown> }[] }>).flatMap((j) => j.steps ?? []))
      if (s.uses?.startsWith("actions/checkout@")) expect(s.with?.["persist-credentials"], f).toBe(false);
  });
  it("no workflow uses pull_request_target or workflow_run", () => {
    for (const f of WF) expect(read(`.github/workflows/${f}`), f).not.toMatch(/^\s*(pull_request_target|workflow_run):/m);
  });
});

describe("scripts/scan-release.sh", () => {
  const PK = ["PRIVATE", "KEY"].join(" "); // built here, so a secret scanner reading this file finds no key
  const B64 = randomBytes(96).toString("base64"); // key-shaped data, made fresh each run
  const run = (...a: string[]) => spawnSync("bash", ["scripts/scan-release.sh", ...a], { encoding: "utf8" });
  const tmp = () => mkdtempSync(join(tmpdir(), "scan-"));
  it("passes a clean tree, fails on a source map, a sourceMappingURL, a keystore and a private key", () => {
    const ok = tmp(); writeFileSync(join(ok, "a.js"), "console.log(1)");
    expect(run(ok).status).toBe(0);
    const cases: Record<string, [string, string]> = { map: ["a.js.map", "{}"], url: ["b.js", "//# sourceMappingURL=b.js.map"], jks: ["up.jks", "x"], pem: ["k.txt", `-----BEGIN ${PK}-----\n${B64}\n-----END ${PK}-----`], crlf: ["k.json", `{"k":"-----BEGIN ${PK}-----\\r\\n${B64}\\r\\n-----END ${PK}-----"}`], css: ["c.css", "a{}\n/*# sourceMappingURL=c.css.map */"], jspem: ["k.js", `const k="-----BEGIN RSA ${PK}-----\\n${B64}\\n-----END RSA ${PK}-----";`] };
    for (const [name, [file, body]] of Object.entries(cases)) {
      const d = tmp(); writeFileSync(join(d, file), body);
      expect(run(d).status, name).toBe(1);
    }
  });
  it("passes a key listed in scripts/scan-allow.txt (a tool's sample input) and a PEM header with no key data after it", () => {
    const allow = readFileSync("scripts/scan-allow.txt", "utf8").split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split(/\s+/)[0]);
    expect(allow.length).toBeGreaterThan(0);
    expect(allow.includes(createHash("sha256").update(B64).digest("hex"))).toBe(false);
    const d = tmp(); writeFileSync(join(d, "gen.js"), `const head="-----BEGIN ${PK}-----";return head+"\\n"+body+"\\n-----END ${PK}-----"`);
    expect(run(d).status).toBe(0);
  });
  it("fails closed: no input, a missing path, a broken archive and an unknown kind are findings, not 'clean'", () => {
    const d = tmp(); writeFileSync(join(d, "bad.tar.gz"), "not a tarball"); writeFileSync(join(d, "bad.zip"), "not a zip"); writeFileSync(join(d, "x.bin"), "x");
    for (const a of [[], [join(d, "missing")], [join(d, "bad.tar.gz")], [join(d, "bad.zip")], [join(d, "x.bin")]]) {
      const r = run(...a); expect(r.status, a.join()).toBe(1); expect(r.stdout).not.toContain("clean");
    }
  });
});

describe("CI and release split", () => {
  const rel = read(".github/workflows/release.yml"), ci = read(".github/workflows/ci.yml");
  it("a release accepts a tag only on a snapshot scripts/mirror.sh pushed, and does not test again", () => {
    expect(rel).toMatch(/\^Mirror-Of: \[0-9a-f\]\{40\}\$/);
    expect(rel).not.toMatch(/npm (run )?(test|typecheck|lint|knip)|vitest|playwright|gh run list/); // it only builds
  });
  it("every release job builds the gated commit", () => {
    const jobs = (parse(rel) as { jobs: Record<string, { needs?: unknown; steps?: { uses?: string; with?: { ref?: string; path?: string } }[] }> }).jobs;
    for (const [name, j] of Object.entries(jobs)) for (const s of j.steps ?? []) if (s.uses?.startsWith("actions/checkout@") && !s.with?.path && name !== "check") expect(s.with?.ref, name).toContain("needs.check.outputs.sha");
  });
  it("each artifact is smoke-tested before it is published", () => {
    for (const kind of ["apk", "aab", "dmg", "site"]) expect(rel).toContain(`smoke-release.sh ${kind}`);
    expect(spawnSync("bash", ["scripts/smoke-release.sh"], { encoding: "utf8" }).status).toBe(2);
  });
  it("mirror.sh is the gate: it runs every check before it pushes, and the other workflows run only on demand (ci.yml also on push, pull request and a nightly schedule)", () => {
    const m = read("scripts/mirror.sh") + read("scripts/gate-steps.sh"); // the steps mirror.sh sources (gate_web_build...) count as mirror.sh's
    for (const c of ["typecheck", "lint", "knip", "actionlint", "npm audit", "npx vitest run", "build:web", "scan-release.sh dist", "npm run -s e2e", "core-guard"]) expect(m, c).toContain(c);
    expect(m.indexOf("npx vitest run")).toBeLessThan(m.indexOf('push_snapshot "$C"'));
    for (const f of readdirSync(".github/workflows")) {
      if (f === "release.yml" || f === "pages.yml") continue;
      const on = (parse(read(`.github/workflows/${f}`)) as { on: Record<string, unknown> }).on;
      expect(Object.keys(on).filter((k) => k !== "workflow_dispatch" && k !== "workflow_call"), f).toEqual(f === "ci.yml" ? ["push", "pull_request", "schedule"] : f === "nightly-quality.yml" ? ["schedule"] : []); // CI1 (ADR 0089, tier T2): ci.yml re-checks every push and pull request in clean Linux runners, nightly-quality.yml runs on a schedule
    }
  });
  describe("what a push leaves to the nightly run", () => {
    type Job = { if?: string; strategy?: { matrix: { browser?: string; part?: number[] } }; steps: { run?: string; env?: Record<string, string> }[] };
    const jobs = (parse(ci) as { jobs: Record<string, Job> }).jobs;
    const nightly = "github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'";
    it("coverage and its floors run only nightly and on demand", () => {
      for (const name of ["coverage", "coverage-floors"]) expect(jobs[name]!.if, name).toBe(nightly);
    });
    it("WebKit opens the apps only nightly and on demand, Chromium on push too", () => {
      expect(jobs.apps!.strategy!.matrix.browser).toBe(`\${{ fromJSON((${nightly}) && '["chromium","webkit"]' || '["chromium"]') }}`);
      expect(jobs.apps!.if).toBe("github.event_name != 'pull_request'");
    });
    it("each browser opens every app once, in four parts", () => {
      expect(jobs.apps!.strategy!.matrix.part).toEqual([1, 2, 3, 4]);
      expect(jobs.apps!.steps.find((s) => s.run?.includes("--shard"))!.run).toContain('--shard="$PART/4"');
    });
    // The summary job's own script, run on made-up results.
    const verdict = (event: string, results: Record<string, string>) => {
      const needs = Object.fromEntries(Object.entries({ static: "success", coverage: "success", "coverage-floors": "success", apps: "success", ...results }).map(([k, result]) => [k, { result }]));
      return spawnSync("bash", ["-eo", "pipefail", "-c", jobs.ci!.steps[0]!.run!], { env: { ...process.env, EVENT: event, NEEDS: JSON.stringify(needs) } }).status === 0;
    };
    it("the result passes a push that skipped coverage, and fails any failed job", () => {
      expect(jobs.ci!.steps[0]!.env!.EVENT).toBe("${{ github.event_name }}");
      expect(verdict("push", { coverage: "skipped", "coverage-floors": "skipped" })).toBe(true);
      for (const event of ["push", "schedule"]) for (const result of ["failure", "cancelled"]) expect(verdict(event, { apps: result }), `${event} ${result}`).toBe(false);
    });
    it("the result still requires coverage and every app nightly and on demand", () => {
      for (const event of ["schedule", "workflow_dispatch"]) {
        expect(verdict(event, {}), event).toBe(true);
        for (const name of ["coverage", "coverage-floors", "apps"]) expect(verdict(event, { [name]: "skipped" }), `${event} ${name}`).toBe(false);
      }
    });
  });
  it("the web app is built once per run and shared by artifact", () => {
    expect(ci).toMatch(/name: web\n/);
    expect(read(".github/workflows/devices.yml")).toContain("inputs.web_built");
  });
});

describe("release and device workflow mechanics", () => {
  it("the device steps run every device and fail at the end (`|| x=1`, never `cmd; x=$?` under bash -e)", () => {
    expect(read(".github/workflows/devices.yml")).not.toMatch(/; [a-z]=\$\?/);
    expect(read(".github/workflows/devices.yml")).toMatch(/ios\.sh --device "iPad[^\n]*\|\| b=1/);
  });
  it("a release builds with the tools commit mirror.sh tested (its Tools-Of trailer), not the tools branch as it is now", () => {
    const rel = read(".github/workflows/release.yml");
    expect(read("scripts/mirror.sh")).toMatch(/Tools-Of: \$TOOLS/);
    expect(rel).toContain("Tools-Of: ");
    expect(rel).not.toMatch(/fetch[^\n]*origin tools|ref: tools\b/);
  });
  it("mirror.sh refuses foreign commits on main, reads the latest snapshot and never skips its checks", () => {
    const m = read("scripts/mirror.sh");
    expect(m).toContain("MIRROR_ALLOW_FOREIGN");
    expect(m).toMatch(/--grep='\^Mirror-Of: /);
    expect(m).not.toMatch(/if \[ "\$\(git rev-parse HEAD\)" = [^\n]*; then\n\s*for c in/);
  });
});
