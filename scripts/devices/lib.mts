// Shared by scripts/devices/*.mts (docs/design/parity.md, E12): the Node hashes to compare with, screenshot baselines per device, and the pass/fail list.
import { execFileSync, type ExecFileSyncOptions } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { decode, diff, encode } from "../pixeldiff.mts";

export const args = process.argv.slice(2);
/** `--name value` or `--name=value`; a bare `--name` is "1". */
export const opt = (name: string, dflt?: string) => {
  const i = args.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (i < 0) return dflt;
  return args[i].includes("=") ? args[i].split("=").slice(1).join("=") : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : "1";
};
export const flag = (name: string) => args.includes(`--${name}`);
export const sh = (cmd: string, a: string[], o: ExecFileSyncOptions = {}) => execFileSync(cmd, a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64e6, ...o }) as string;
export const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** Retries `get` until it returns something truthy or `ms` runs out. */
export async function until<T>(get: () => T | Promise<T>, ms: number, every = 500): Promise<T | undefined> {
  for (const end = Date.now() + ms; ; await wait(every)) {
    const v = await Promise.resolve().then(get).catch(() => undefined);
    if (v || Date.now() > end) return v || undefined;
  }
}

type File = { zones: string[]; recordings: { app: string; hash: Record<string, string> }[] };
export const recordings = JSON.parse(readFileSync("test/parity/recordings.json", "utf8")) as File;
export type Result = { zone: string; recorded?: string; locale: string; done: boolean; hashes: Record<string, string> };
/** Reads the debug screen's line (src/app/debug.tsx logs `parity-result {json}` when every replay is done) out of any log text. */
export const parityLine = (log: string): Result | undefined => {
  const m = log.match(/parity-result (\{.*\})/);
  return m ? (JSON.parse(m[1]) as Result) : undefined;
};

/** Node's hashes for a zone: the recorded ones, else a fresh Node replay in that zone (a phone or Mac set to another zone). */
const replayed: Record<string, Record<string, string>> = {};
export function nodeHashes(zone: string, recorded?: string): Record<string, string> {
  if (recorded) return Object.fromEntries(recordings.recordings.map((r) => [r.app, r.hash[recorded]]));
  return (replayed[zone] ??= JSON.parse(sh("npx", ["tsx", "scripts/devices/lib.mts", "--node-hashes"], { env: { ...process.env, TZ: zone } })) as Record<string, string>);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href && flag("node-hashes")) {
  const { recordings: all, replay } = await import("../../test/parity/replay.ts");
  const out: Record<string, string> = {};
  for (const r of all.recordings) out[r.app] = (await replay(r)).hash;
  console.log(JSON.stringify(out));
  process.exit(0);
}

const ok: string[] = [], bad: string[] = [], skipped: string[] = [];
const t0 = Date.now();
export const secs = (since = t0) => `${Math.round((Date.now() - since) / 1000)} s`;
export const log = (s: string) => console.log(`  [${secs()}] ${s}`);
export const expect = (name: string, pass: boolean) => ((pass ? ok : bad).push(name), log(`${pass ? "✓" : "✗"} ${name}`), pass);
export const skip = (name: string, why: string) => (skipped.push(`${name}: ${why}`), log(`– ${name}: ${why}`));

/** Every replay must equal Node's for the zone the device runs in. */
export function checkParity(where: string, got: Result | undefined) {
  if (!expect(`${where}: the parity screen reported (a build with EXPO_PUBLIC_UTOPIA_DEBUG=1)`, !!got?.done)) return;
  const want = nodeHashes(got!.zone, got!.recorded), off = recordings.recordings.filter((r) => got!.hashes[r.app] !== want[r.app]);
  expect(`${where} ${got!.zone} ${got!.locale}: ${recordings.recordings.length - off.length} of ${recordings.recordings.length} replays match Node${got!.recorded ? "" : " (Node replayed in this zone)"}${off.map((r) => `\n      ${r.app}: ${got!.hashes[r.app]} (Node ${want[r.app]})`).join("")}`, !off.length);
}

/** Box-averages a screenshot down by `f` (a phone's 3x → 1x): small baselines, and sub-pixel text noise averages out. */
export function shrink(png: Buffer, f: number) {
  const a = decode(png);
  if (f <= 1) return encode(a);
  const w = Math.floor(a.width / f), h = Math.floor(a.height / f), out = { width: w, height: h, data: Buffer.alloc(w * h * 4) };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let ch = 0; ch < 4; ch++) {
        let s = 0;
        for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) s += a.data[((y * f + dy) * a.width + x * f + dx) * 4 + ch];
        out.data[(y * w + x) * 4 + ch] = Math.round(s / (f * f));
      }
  return encode(out as never);
}

/**
 * Screenshots against test/baselines/<os>/ (per device: fonts, density and safe areas differ). A missing baseline is written, also to
 * review/devices/new/<os> (the CI artifact to commit), and reported, not failed. A changed one leaves .actual/.baseline/.diff PNGs in review/devices/<os>.
 * `maxRatio` is the share of pixels that may change (see `allowed`).
 */
export function baselines(os: string, update = flag("update")) {
  const base = `test/baselines/${os}`, out = `review/devices/${os}`, fresh: string[] = [];
  mkdirSync(base, { recursive: true }), mkdirSync(out, { recursive: true });
  return {
    check(file: string, shot: Buffer, maxRatio = 0.002) {
      if (update || !existsSync(`${base}/${file}`)) {
        if (!update) fresh.push(file), mkdirSync(`review/devices/new/${os}`, { recursive: true }), writeFileSync(`review/devices/new/${os}/${file}`, shot);
        return writeFileSync(`${base}/${file}`, shot), log(`wrote ${base}/${file}`);
      }
      const d = diff(readFileSync(`${base}/${file}`), shot, { maxRatio }), at = (s: string) => `${out}/${file.replace(".png", s)}`;
      if (!d.ok) writeFileSync(at(".actual.png"), shot), copyFileSync(`${base}/${file}`, at(".baseline.png")), d.image && writeFileSync(at(".diff.png"), d.image);
      expect(`${os}/${file}: ${d.changed} pixels changed (${(d.ratio * 100).toFixed(3)}%, allowed ${(maxRatio * 100).toFixed(1)}%)`, d.ok);
    },
    done: () => fresh.length && console.log(`${process.env.CI ? "::warning::" : ""}no ${os} baseline for ${fresh.length} screens: wrote them to ${base} and review/devices/new/${os}; commit them to check this device`),
  };
}

/** Changed-pixel ratio allowed per screen. A phone or simulator runs on its real clock, which we can't stop: Home shows it, Showcase counts down. */
export const allowed = (screen: string) => (["home", "showcase"].includes(screen) ? 0.02 : 0.002);

/** The summary, and the exit code: 1 if anything failed. */
export function finish(title: string) {
  console.log(`\n${title}: ${bad.length ? "FAIL" : "PASS"} in ${secs()} (${ok.length} passed, ${bad.length} failed, ${skipped.length} not checked)`);
  if (bad.length) console.log(bad.map((n) => `✗ ${n}`).join("\n"));
  if (skipped.length) console.log(skipped.map((n) => `– ${n}`).join("\n"));
  return bad.length ? 1 : 0;
}

/**
 * The phones' report (scripts/devices/{android,ios}.sh): lib.mts --report <os> <dir> <scale> <title>. Reads what their Maestro runs left in <dir>:
 * each run-<check>/report.xml (a flow passed or failed), the parity-result lines the parity flow logged, the shots (<screen>-<mode>.png,
 * scaled down by <scale> and checked against test/baselines/<os>; none when <os> is "-"), and checks.txt (the shell's own ✓/✗/– lines).
 */
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href && flag("report")) {
  const [os, dir, scale, title] = args.slice(1), { readdirSync } = await import("node:fs"), runs = readdirSync(dir).filter((d) => d.startsWith("run-")).sort();
  for (const run of runs) {
    const xml = existsSync(`${dir}/${run}/report.xml`) ? readFileSync(`${dir}/${run}/report.xml`, "utf8") : "", fail = xml.match(/<failure[^>]*message="([^"]*)"/)?.[1];
    expect(run.slice(4) + (!xml ? `: no result (${dir}/${run}/maestro.log)` : fail ? `: ${fail}` : ""), !!xml && !fail);
    const logs = readdirSync(`${dir}/${run}`, { recursive: true }).map(String).filter((f) => f.endsWith("logs/maestro.log"));
    for (const f of logs) for (const m of readFileSync(`${dir}/${run}/${f}`, "utf8").matchAll(/parity-result \{.*\}/g)) checkParity(os, parityLine(m[0]));
  }
  const shots = os === "-" ? undefined : baselines(os), pngs = runs.flatMap((r) => readdirSync(`${dir}/${r}`, { recursive: true }).map((f) => `${dir}/${r}/${f}`)).filter((f) => f.includes("/shots/"));
  for (const file of shots ? pngs : []) {
    const [, name, mode] = file.match(/([a-z]+)-(\w+)\.png$/)!, png = readFileSync(file);
    shots!.check(`${name}-${Math.round(png.readUInt32BE(16) / +scale)}-${mode}.png`, shrink(png, +scale), allowed(name));
  }
  if (pngs.length) shots?.done();
  if (existsSync(`${dir}/checks.txt`)) for (const l of readFileSync(`${dir}/checks.txt`, "utf8").split("\n").filter(Boolean)) l[0] === "–" ? skip(...(l.slice(2).split(": ") as [string, string])) : expect(l.slice(2), l[0] === "✓");
  process.exit(finish(title));
}
