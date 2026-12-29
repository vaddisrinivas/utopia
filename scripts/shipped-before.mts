// packages/runtime/shippedBefore.json: the revision of every built-in app file an earlier release shipped, from the release tags and UNTAGGED. A copy with one of them is Utopia's own older
// one and goes at the next start; any other copy is the person's (packages/runtime/startersKept.ts).
//   npx tsx scripts/shipped-before.mts            write it (after a release: its tag is new; without a tag, name its commit in UNTAGGED)
//   npx tsx scripts/shipped-before.mts --check    exit 1 when a release is missing in it (test/open-asks.test.tsx)
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { catalogFile, parsePackage } from "@utopia/runtime/package";
import { withPresets, type Preset } from "@utopia/runtime/presets";
import { STARTERS } from "@utopia/runtime/starters";
import { contentOf, rev } from "@utopia/spec/sign";

const root = `${import.meta.dirname}/../`, FILE = `${root}packages/runtime/shippedBefore.json`, FROM = "v2.5.0"; // before it the files had another format
const CONTENT = `${root}packages/device/shippedContent.gen.json`;
const git = (...a: string[]) => execFileSync("git", ["-C", root, ...a], { encoding: "utf8", maxBuffer: 1 << 27, stdio: ["ignore", "pipe", "ignore"] });
const newer = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
const json = (f: string) => JSON.parse(readFileSync(`${root}${f}`, "utf8")) as Record<string, unknown>;
/** Given out without a tag: the last commit of that version on the public main. */
const UNTAGGED: Record<string, string> = { "v2.8.5": "5fa9495c71ecdf40aa4248281305a5e45eaa0a94", "v2.8.9": "77bed5b21c4ffd335046d6b4cf34d76c783f9091", "v2.8.11": "98b17b5918581c33e143e3942a10b5c15d03bed9" };
/** Where the files of each release up to `now` are, oldest first. A version with What's new notes (`noted`) that is in neither place throws: the apps nobody changed on its devices would count as the person's own, and stay old. */
export function releasesOf(now: string, tags: string[], noted: string[], untagged = UNTAGGED): string[] {
  const at = new Map([...Object.entries(untagged), ...tags.filter((t) => /^v[\d.]+$/.test(t) && newer(t, now) < 0).map((t) => [t, t] as const)]);
  const lost = noted.map((v) => `v${v}${v.split(".").length < 3 ? ".0" : ""}`).filter((v) => newer(v, now) < 0 && !at.has(v));
  if (lost.length) throw new Error(`${lost.join(", ")} went out, but has no tag here (git fetch --tags) and no commit in UNTAGGED (scripts/shipped-before.mts)`);
  return [...at].filter(([v]) => newer(v, FROM) >= 0).sort(([a], [b]) => newer(a, b)).map(([, ref]) => ref);
}
const releases = () => releasesOf(`v${String(json("package.json").version)}`, git("tag", "-l", "v*.*.*").trim().split("\n"), Object.keys(json("packages/device/whatsnew.json")));
export function shippedBefore(): Record<string, string[]> {
  const tags = releases();
  return Object.fromEntries(STARTERS.map(({ utopia: { id } }) => [id, [...new Set(tags.filter((t) => git("ls-tree", "--name-only", t, `apps/${id}.utopia.json`)).map((t) => rev(parsePackage(JSON.parse(git("show", `${t}:apps/${id}.utopia.json`))))))]]));
}
export const text = () => `{\n${Object.entries(shippedBefore()).map(([id, revs]) => `  ${JSON.stringify(id)}: ${JSON.stringify(revs).replaceAll(",", ", ")}`).join(",\n")}\n}\n`;
/** Every app, preset and game each release shipped, by what an installed copy of it holds (`contentOf`, 12 hex digits, so 8 base64 letters each, one after another: smallest gzipped; the closing ! stops gitleaks reading an app id with "key" in it as an API key), for packages/device/shipped.ts. */
export function shippedContent(): Record<string, string[]> {
  const out: Record<string, Set<string>> = {}, read = new Map<string, unknown>(); // by blob: most files are the same from tag to tag
  for (const t of releases()) {
    const files = git("ls-tree", "-r", t, "apps", "games").split("\n").map((l) => l.split(/\s+/)).filter(([, , , f]) => /^(apps|apps\/retired|games)\/[^/]+\.utopia\.json$|presets\/[^/]+\.preset\.json$/.test(f ?? ""));
    const all = files.map(([, , blob, f]) => ({ f: f!, v: read.get(blob!) ?? read.set(blob!, JSON.parse(git("cat-file", "blob", blob!))).get(blob!) }));
    const apps = all.filter((x) => x.f.endsWith(".utopia.json")).map((x) => x.v), presets = all.filter((x) => x.f.endsWith(".preset.json")).map((x) => x.v as Preset);
    for (const file of withPresets(apps as never, presets) as object[]) {
      try { const { app } = catalogFile(structuredClone(file)); (out[app.utopia.id] ??= new Set()).add(contentOf(app).slice(0, 12)); } catch { /* a file this build can't read stays as it is on devices too */ }
    }
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, h]) => [id, [...h]]));
}
const contentText = () => `{\n${Object.entries(shippedContent()).map(([id, h]) => `${JSON.stringify(id)}:"${Buffer.from(h.join(""), "hex").toString("base64")}!"`).join(",\n")}\n}\n`;
export const stale = () => readFileSync(FILE, "utf8") !== text() || readFileSync(CONTENT, "utf8") !== contentText();

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv.includes("--check")) (writeFileSync(FILE, text()), writeFileSync(CONTENT, contentText()));
  else if (stale()) { console.error("a shipped list (shippedBefore.json, shippedContent.gen.json) is out of date: npx tsx scripts/shipped-before.mts"); process.exit(1); }
}
