import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { hex, parseEntry, type GameEntry } from "@utopia/spec/gameEntry";

/** Every file under `dir`, as paths relative to it. */
export const walk = (dir: string, at = ""): string[] =>
  readdirSync(join(dir, at), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(dir, `${at}${f.name}/`) : [`${at}${f.name}`])).sort();

/** `files` as the folder holds them: path, SHA-256, size. */
export const pinFiles = (dir: string) => walk(dir).map((path) => { const b = readFileSync(join(dir, path)); return { path, sha256: hex(b), bytes: b.length }; });

/**
 * Web games in `root` (ADR 0026): `games/<id>/entry.json` and the mirrored files in `games/<id>/files/`. Every entry must be valid and its mirror must be exactly its
 * pinned files, byte for byte: a file that differs, is missing or isn't listed stops the publish.
 */
export function readGames(root = "games"): { id: string; dir: string; entry: GameEntry }[] {
  if (!existsSync(root)) return [];
  if (root === "games" && existsSync("scripts/games-build.mjs")) execFileSync("node", ["scripts/games-build.mjs", "--if-needed"], { stdio: "inherit" }); // the engines' pages are build output (npm run games)
  return readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(root, d.name, "entry.json"))).map((d) => {
    const dir = join(root, d.name), entry = parseEntry(readFileSync(join(dir, "entry.json"), "utf8")), have = new Map(pinFiles(join(dir, "files")).map((f) => [f.path, f]));
    for (const f of entry.files) if (have.get(f.path)?.sha256 !== f.sha256 || have.get(f.path)?.bytes !== f.bytes) throw new Error(`games/${d.name}: ${f.path} doesn't match its pinned hash (or isn't mirrored)`);
    for (const p of have.keys()) if (!entry.files.some((f) => f.path === p)) throw new Error(`games/${d.name}: ${p} is mirrored but not listed in entry.json`);
    return { id: d.name, dir, entry };
  }).sort((a, b) => (a.id < b.id ? -1 : 1));
}
