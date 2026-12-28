// scripts/publish.mts: `--kind games` publishes games/ the way apps/ always was (signed files, signed index, README), and the default is still apps.
// Runs the real script in a throwaway folder with a throwaway key (UTOPIA_KEY); the project's own key is never read.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { keygen, verify } from "@utopia/spec/sign";

const root = resolve(__dirname, "..");
const read = (f: string) => JSON.parse(readFileSync(f, "utf8"));
const work = mkdtempSync(join(tmpdir(), "publish-kinds-"));
writeFileSync(join(work, "brand.json"), JSON.stringify({ repo: "someone/kitchen-pal" }));
writeFileSync(join(work, "key"), keygen().secret);
const game = { ...read(join(root, "apps/habits.utopia.json")) };
game.utopia = { ...game.utopia, id: "orbit", category: "Games" };
mkdirSync(join(work, "games"));
writeFileSync(join(work, "games/orbit.utopia.json"), JSON.stringify(game));
mkdirSync(join(work, "apps"));
cpSync(join(root, "apps/habits.utopia.json"), join(work, "apps/habits.utopia.json"));
const publish = (...all: (string | { cwd: string })[]) => { const args = all.filter((x) => typeof x === "string"), cwd = all.flatMap((x) => (typeof x === "string" ? [] : [x.cwd]))[0] ?? work; return execFileSync(process.execPath, [createRequire(__filename).resolve("tsx/cli"), "--tsconfig", join(root, "tsconfig.json"), join(root, "scripts/publish.mts"), ...args], { cwd, env: { ...process.env, VITEST: "", UTOPIA_KEY: join(work, "key") }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); };

describe("publish.mts --kind", () => {
  it("games: a signed games/<id> file, a signed index that points at it, and a README naming the games branch", () => {
    const out = join(work, "out-games");
    expect(publish(out, "--kind", "games")).toMatch(/published 1 games as/);
    const file = read(join(out, "games/orbit.utopia.json")), index = read(join(out, "index.json"));
    expect(verify(file)).toBeTruthy();
    expect(verify(index)).toBeTruthy();
    expect(index).toMatchObject({ name: "Utopia games", count: 1, apps: [{ name: game.name, url: "games/orbit.utopia.json", utopia: { id: "orbit", category: "Games", rev: file.utopia.rev } }] });
    expect(existsSync(join(out, "apps"))).toBe(false);
    expect(readFileSync(join(out, "README.md"), "utf8")).toContain("someone/kitchen-pal/games/index.json");
  });
  it("the default is apps, exactly as before: apps/<id>, 'Utopia apps', packs.json", () => {
    const out = join(work, "out-apps");
    expect(publish(out)).toMatch(/published 1 apps and \d+ packs as/);
    const index = read(join(out, "index.json"));
    expect(index).toMatchObject({ name: "Utopia apps", count: 1, apps: [{ url: "apps/habits.utopia.json" }] });
    expect(verify(read(join(out, "apps/habits.utopia.json")))).toBeTruthy();
    expect(existsSync(join(out, "packs.json"))).toBe(true);
    expect(existsSync(join(out, "games"))).toBe(false);
  });
  it("apps/hold.json: held ids (or id* prefixes) are not signed, listed or written", () => {
    const hold = (id: string) => { const f = join(work, `apps/${id}.utopia.json`), a = read(join(root, "apps/habits.utopia.json")); a.utopia = { ...a.utopia, id }; writeFileSync(f, JSON.stringify(a)); };
    hold("echo-game"); hold("echo-game-pro");
    writeFileSync(join(work, "apps/hold.json"), JSON.stringify([{ id: "echo-game*", why: "test" }]));
    const out = join(work, "out-hold"), log = publish(out);
    expect(log).toMatch(/held: echo-game(-pro)?, echo-game(-pro)?/);
    expect(read(join(out, "index.json")).count).toBe(1);
    expect(existsSync(join(out, "apps/echo-game.utopia.json")) || existsSync(join(out, "apps/echo-game-pro.utopia.json"))).toBe(false);
  });
  it("an app is dated by when it was signed, or by its commit where this clock is behind; a preset is as new as its base app", () => {
    const repo = mkdtempSync(join(tmpdir(), "publish-dates-")), git = (day: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: repo, env: { ...process.env, GIT_COMMITTER_DATE: day, GIT_AUTHOR_DATE: day } });
    const base = join(repo, "apps/habits.utopia.json"), commit = (day: string, f: string) => { git(day, "add", f); git(day, "commit", "-qm", f); }, sec = (day: string) => Date.parse(day) / 1000;
    mkdirSync(join(repo, "apps/presets"), { recursive: true }); git("", "init", "-q");
    writeFileSync(join(repo, "brand.json"), readFileSync(join(work, "brand.json")));
    writeFileSync(join(repo, "apps/presets/habits-two.preset.json"), JSON.stringify({ extends: "habits", patch: [{ op: "replace", path: "/utopia/id", value: "habits-two" }, { op: "replace", path: "/name", value: "Habits Two" }] })); commit("2020-01-01T00:00:00Z", "apps/presets");
    cpSync(join(root, "apps/habits.utopia.json"), base); commit("2021-01-01T00:00:00Z", "apps/habits.utopia.json");
    const dates = (out: string) => { const from = Date.now(); publish(join(repo, out), { cwd: repo }); const apps = (read(join(repo, out, "index.json")) as { apps: { utopia: { id: string; updated: number } }[] }).apps; return { from, signed: ["habits", "habits-two"].map((id) => read(join(repo, out, `apps/${id}.utopia.json`)).signature.at as number), listed: Object.fromEntries(apps.map((x) => [x.utopia.id, x.utopia.updated])) }; };
    const old = dates("out");
    expect(old.listed).toEqual({ habits: sec("2021-01-01T00:00:00Z"), "habits-two": sec("2021-01-01T00:00:00Z") });
    for (const at of old.signed) expect(at).toBeGreaterThanOrEqual(old.from - 1000);
    writeFileSync(base, `${readFileSync(base, "utf8")}\n`); commit("2090-01-01T00:00:00Z", "apps/habits.utopia.json");
    expect(dates("out2").signed).toEqual([Date.parse("2090-01-01T00:00:00Z"), Date.parse("2090-01-01T00:00:00Z")]);
  });
  it("refuses a kind it doesn't know", () => {
    expect(() => publish(join(work, "out-x"), "--kind", "movies")).toThrow(/--kind is one of apps, games/);
  });
});
