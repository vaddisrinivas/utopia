// @no-shell
// @isolate: it reads the ops registered in this process, and another file in the shared one registers more (media.trim, webrtc.call)
// The first-class ratchet (owner directive 2026-12-14): no cell of docs/reference/first-class.json may get worse, and a new row may not land below native
// on a platform that is already live where the platform has a native API. Improve a cell, then run `npx tsx scripts/first-class.mts` to lock it in.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { FINE, RANK, build, dirOf, gapsOf, live, payload, render } from "../scripts/first-class.mts";

type Fine = (typeof FINE)[number];
type Cell = "native" | "web" | "fallback" | "missing" | "n/a";
type Row = { kind: string; id: string; feature: string; api: Partial<Record<Fine, string>>; fine: Record<Fine, { cell: Cell; ev: string }> };

const key = (r: Pick<Row, "kind" | "id">) => `${r.kind}:${r.id}`;
const file = JSON.parse(readFileSync("docs/reference/first-class.json", "utf8")) as { rows: Row[] };
/** What master holds (the lane's start), so regenerating the file to hide a regression still fails; the file itself when master has none. */
const master = (() => { try { return (JSON.parse(execFileSync("git", ["show", "master:docs/reference/first-class.json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })) as { rows: Row[] }).rows; } catch { return file.rows; } })();
const now = build().rows as Row[];

const worse = (base: Row[]) => {
  const cur = new Map(now.map((r) => [key(r), r]));
  return base.flatMap((b) => FINE.flatMap((f) => {
    const was = b.fine[f].cell, is = cur.get(key(b))?.fine[f].cell;
    return is && b.fine[f].cell !== "n/a" && RANK[is] < RANK[was] ? [`${key(b)} on ${f}: ${was} -> ${is}`] : [];
  }));
};

describe("first-class matrix", () => {
  it("a package is found from a worktree inside the checkout, and a listed one that is not installed stops the run instead of reading as missing", () => {
    const top = mkdtempSync(join(tmpdir(), "first-class-")), tree = join(top, "worktrees", "a"), at = join(top, "node_modules", "expo-clipboard");
    mkdirSync(tree, { recursive: true });
    expect(() => dirOf("expo-clipboard", tree)).toThrow(/not installed/);
    mkdirSync(at, { recursive: true });
    expect(dirOf("expo-clipboard", tree)).toBe(at);
    expect(dirOf("no-such-package", tree)).toBeUndefined();
  });
  it("every native op maps to a feature", () => expect(build().unmapped).toEqual([]));
  it("no cell is worse than the committed baseline", () => expect(worse(file.rows)).toEqual([]));
  it("no cell is worse than master's baseline", () => expect(worse(master)).toEqual([]));
  it("a new row is native wherever its platform is live and has a native API", () => {
    const known = new Set(master.map(key)), liveNow = live(master as never);
    const bad = (gapsOf(now.filter((r) => !known.has(key(r))) as never) as { row: Row; fine: Fine }[]).filter((g) => liveNow[g.fine]).map((g) => `${key(g.row)} on ${g.fine}: ${g.row.fine[g.fine].cell} (${g.row.api[g.fine]})`);
    expect(bad, "new rows must be native where the platform has an API: add the native path, or the feature's probe in scripts/first-class.mts").toEqual([]);
  });
  it("the committed matrix is current: regenerate with `npx tsx scripts/first-class.mts`", () => {
    const cells = (rows: Row[]) => rows.map((r) => `${key(r)} ${FINE.map((f) => r.fine[f].cell).join(",")}`);
    expect(cells(file.rows)).toEqual(cells(now));
    expect(readFileSync("docs/reference/first-class.md", "utf8")).toBe(render(now as never));
    expect(payload(now as never).rows.length).toBe(file.rows.length);
  });
});
