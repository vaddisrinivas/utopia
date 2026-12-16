// scripts/publish.mts: `--kind games` publishes games/ the way apps/ always was (signed files, signed index, README), and the default is still apps.
// Runs the real script in a throwaway folder with a throwaway key (UTOPIA_KEY); the project's own key is never read.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { keygen, verify } from "../packages/sync/sign";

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
const publish = (...args: string[]) => execFileSync(join(root, "node_modules/.bin/tsx"), ["--tsconfig", join(root, "tsconfig.json"), join(root, "scripts/publish.mts"), ...args], { cwd: work, env: { ...process.env, VITEST: "", UTOPIA_KEY: join(work, "key") }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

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
  it("refuses a kind it doesn't know", () => {
    expect(() => publish(join(work, "out-x"), "--kind", "movies")).toThrow(/--kind is one of apps, games/);
  });
});
