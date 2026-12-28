// A custom build made on this machine: npm run build:custom -- --profile profiles/family.json [--dry-run] [--out dist-custom]
// With no --profile it asks (a preset, the platforms, what to leave out). Steps: validate the profile, show what is in and out, build each
// platform with the existing scripts (release-android.sh, release-ios.sh, mac.sh, expo export), then write the artifacts, a manifest signed with
// your key and SHA256SUMS. Store keys (ANDROID_KEYSTORE, APPLE_TEAM_ID, MAC_SIGN_IDENTITY, ...) come from your environment as for a release; nothing
// here prints, copies or stores them. The signing key is .utopia-key (or UTOPIA_BUILD_KEY: a file path), the one scripts/sign.mts makes. docs/guide/custom-builds.md
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { createInterface } from "node:readline/promises";
import { profileErrors, planOf, schemaText, summary, AI, NATIVES, PLATFORMS, type Plan, type Profile } from "./profile";
import { ROUTES } from "@utopia/sync/routes";
import { fingerprint, keyOf, keygen, sign } from "@utopia/spec/sign";

type Brand = Parameters<typeof planOf>[1];
export type Exec = (cmd: string, args: string[], env: Record<string, string>) => number;
const sh: Exec = (cmd, args, env) => spawnSync(cmd, args, { stdio: "inherit", env: { ...process.env, ...env } }).status ?? 1;

const BRAND = "brand.json", HELD = "brand.json.custom-build-original";
const readJson = <T,>(f: string) => JSON.parse(readFileSync(f, "utf8")) as T;

/** The commands for each platform, in order. Android and iOS are prebuilt again (`--clean`) because the profile changes the config plugins. */
export function steps(platforms: Profile["platforms"], web = "dist") {
  const expoWeb = [["npx", ["expo", "export", "-p", "web"]], ["node", ["scripts/pwa.mjs"]]] as const;
  const per: Record<(typeof PLATFORMS)[number], (readonly [string, readonly string[], Record<string, string>?])[]> = {
    web: [...expoWeb],
    "android-apk": [["npx", ["expo", "prebuild", "-p", "android", "--no-install", "--clean"]], ["sh", ["scripts/release-android.sh"]]],
    "android-aab": [["npx", ["expo", "prebuild", "-p", "android", "--no-install", "--clean"]], ["sh", ["scripts/release-android.sh"]]],
    ios: [["npx", ["expo", "prebuild", "-p", "ios", "--no-install", "--clean"]], ["sh", ["scripts/release-ios.sh"]]],
    "mac-dmg": [...expoWeb, ["sh", ["scripts/mac.sh"], { WEB: web }]],
  };
  const seen = new Set<string>();
  return platforms.flatMap((p) => per[p].filter((s) => (seen.has(JSON.stringify(s)) ? false : (seen.add(JSON.stringify(s)), true))).map(([cmd, args, env]) => ({ platform: p, cmd, args: [...args], env: env ?? {} })));
}

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
/** SHA256SUMS text for every file under `dir` (the sums file and its signature left out). */
export const sums = (dir: string) => walk(dir).filter((f) => !/SHA256SUMS/.test(f)).sort().map((f) => `${createHash("sha256").update(readFileSync(f)).digest("hex")}  ${relative(dir, f)}`).join("\n") + "\n";

/** Your signing key: UTOPIA_BUILD_KEY (a file path) or .utopia-key, made on first use like scripts/sign.mts. Read here, never printed. */
export function secretKey(): string {
  const f = process.env.UTOPIA_BUILD_KEY || ".utopia-key";
  if (!existsSync(f)) {
    if (process.env.UTOPIA_BUILD_KEY) throw new Error("UTOPIA_BUILD_KEY: no file at that path");
    writeFileSync(f, keygen().secret, { mode: 0o600 });
  }
  return readFileSync(f, "utf8").trim();
}

export type Opts = { profile: Profile; dry?: boolean; out?: string; exec?: Exec; log?: (s: string) => void; secret?: string };
/** Validate, show, build, sign. Returns the output folder (dry run: nothing is built or written). */
export function build({ profile, dry, out = "dist-custom", exec = sh, log = console.log, secret }: Opts): string {
  const brand = readJson<Brand>(BRAND), bad = profileErrors(profile, brand);
  if (bad.length) throw new Error(`Profile ${profile.name}:\n- ${bad.join("\n- ")}`);
  const plan = planOf(profile, brand), run = steps(profile.platforms), dir = join(out, profile.name);
  summary(profile, plan).forEach((l) => log(l));
  const env = (m: string): Record<string, string> => ({ UTOPIA_DROP: JSON.stringify(plan.drop), UTOPIA_STUB: plan.stub.join(","), EXPO_PUBLIC_UTOPIA_BUILD: m });
  if (dry) {
    log(`\ndry run: ${run.length} steps, nothing built (the environment each gets: UTOPIA_DROP, UTOPIA_STUB, EXPO_PUBLIC_UTOPIA_BUILD)`);
    run.forEach((s, i) => log(`  ${i + 1}. ${s.platform}: ${[s.cmd, ...s.args].join(" ")}`));
    log(`  → ${dir}/ (artifacts, manifest.json, SHA256SUMS, SHA256SUMS.sig.json)`);
    return dir;
  }
  const key = secret ?? secretKey(), signed = sign(plan.manifest, key), m = JSON.stringify(signed);
  if (existsSync(HELD)) throw new Error(`${HELD} exists: an earlier custom build stopped before it put brand.json back. Compare the two, keep the right one as brand.json, delete the other, and run again`);
  renameSync(BRAND, HELD); // the build reads brand.json: the original is held aside and put back in `finally`
  const restore = () => existsSync(HELD) && renameSync(HELD, BRAND);
  process.once("SIGINT", () => (restore(), process.exit(130)));
  try {
    writeFileSync(BRAND, JSON.stringify(plan.brand, null, 2) + "\n");
    for (const s of run) if (exec(s.cmd, s.args, { ...env(m), ...s.env })) throw new Error(`${s.platform}: ${[s.cmd, ...s.args].join(" ")} failed`);
    rmSync(dir, { recursive: true, force: true }); // an earlier build's files would be signed as this one's
    mkdirSync(dir, { recursive: true });
    collect(profile, plan, dir);
  } finally {
    restore();
  }
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(signed, null, 2) + "\n");
  const text = sums(dir);
  writeFileSync(join(dir, "SHA256SUMS"), text);
  writeFileSync(join(dir, "SHA256SUMS.sig.json"), JSON.stringify(sign({ sums: createHash("sha256").update(text).digest("hex") }, key)) + "\n");
  log(`\n${dir}: signed with ${fingerprint(keyOf(key))}`);
  return dir;
}

/** Copies what the scripts made into the output folder. */
function collect(profile: Profile, plan: Plan, dir: string) {
  const name = plan.brand.name, take = (from: string, to: string) => existsSync(from) && cpSync(from, join(dir, to), { recursive: true });
  for (const p of profile.platforms) {
    if (p === "web") take("dist", "web");
    if (p === "android-apk") take(`dist-native/android/${name}.apk`, `${name}.apk`);
    if (p === "android-aab") take(`dist-native/android/${name}.aab`, `${name}.aab`);
    if (p === "ios") take("dist-native/ios", "ios");
    if (p === "mac-dmg") for (const f of [`${name}.app`, `${name}.dmg`]) take(`dist-mac/${f}`, `mac/${f}`); // other builds may lie there too
  }
}

// --- the command line ---
const flag = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? undefined : process.argv[i + 1]?.startsWith("--") ? "" : process.argv[i + 1] ?? ""; };

/** Picks a preset, then the platforms and what to leave out, by number. Returns the profile (saved to profiles/ if you name it). */
async function ask(): Promise<Profile> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const presets = readdirSync("profiles").filter((f) => f.endsWith(".json") && !f.includes("schema")).map((f) => f.replace(/\.json$/, ""));
  const multi = async (q: string, all: readonly string[], now: readonly string[]) => {
    console.log(`\n${q}`);
    all.forEach((x, i) => console.log(`  ${i + 1}. ${now.includes(x) ? "[x]" : "[ ]"} ${x}`));
    const a = (await rl.question("numbers to keep, comma-separated (enter = as shown): ")).trim();
    return a ? a.split(/[\s,]+/).map((n) => all[Number(n) - 1]).filter(Boolean) : [...now];
  };
  console.log("Presets:");
  presets.forEach((p, i) => console.log(`  ${i + 1}. ${p}`));
  const base = readJson<Profile>(`profiles/${presets[Number((await rl.question("Start from (number): ")).trim()) - 1] ?? presets[0]}.json`);
  const f = base.features ?? {};
  const profile: Profile = { ...base, platforms: (await multi("Platforms", PLATFORMS, base.platforms)) as Profile["platforms"], features: { ...f,
    natives: await multi("Phone features in the build", Object.keys(NATIVES), f.natives ?? Object.keys(NATIVES)),
    sync: (await multi("Sync transports", ROUTES, f.sync ?? ROUTES)) as never, ai: (await multi("AI providers", AI, f.ai ?? AI)) as never } };
  const save = (await rl.question("Save as profile name (enter = don't save): ")).trim();
  rl.close();
  if (save) writeFileSync(`profiles/${save}.json`, JSON.stringify({ ...profile, name: save }, null, 2) + "\n");
  return save ? { ...profile, name: save } : profile;
}

if (process.argv[1]?.endsWith("custom.mts")) {
  (async () => {
    if (process.argv.includes("--write-schema")) return writeFileSync("profiles/profile.schema.json", schemaText());
    const file = flag("profile"), profile = file ? readJson<Profile>(file) : await ask();
    build({ profile, dry: process.argv.includes("--dry-run"), out: flag("out") || undefined });
  })().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
