// The local custom builder (docs/guide/custom-builds.md): the profile schema and presets, what a profile turns into, the CLI's dry run and signed
// output, the bundle with a library left out, and the app enforcing the signed manifest it carries.
import { compile } from "../scripts/lib/catalog";
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { planOf, profileErrors, profileSchema, schemaText, summary, type Profile } from "../scripts/profile";
import { keygen, verify } from "@utopia/spec/sign";
// @ts-expect-error tsx-only script path
import { build, steps, sums } from "../scripts/custom.mts";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-router", () => ({ router: {} })); // Diagnostics opens another screen
vi.doMock("expo-localization", () => ({ getLocales: () => [{ languageCode: "de" }] })); // the phone is set to German
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });

const ROOT = resolve(__dirname, ".."), brand = JSON.parse(readFileSync(`${ROOT}/brand.json`, "utf8"));
const PRESETS = readdirSync(`${ROOT}/profiles`).filter((f) => f.endsWith(".json") && !f.includes("schema")).map((f) => f.replace(/\.json$/, ""));
const preset = (n: string) => JSON.parse(readFileSync(`${ROOT}/profiles/${n}.json`, "utf8")) as Profile;
const ok: Profile = { name: "t", platforms: ["web"] };

describe("the profile schema", () => {
  it("every preset is valid, and the five asked for exist", () => {
    expect(PRESETS.sort()).toEqual(["enterprise", "example-small-company", "family", "full", "minimal", "offline-only"]);
    for (const n of PRESETS) expect(profileErrors(preset(n), brand), n).toEqual([]);
  });
  it("profiles/profile.schema.json is the one made from the code", () => {
    expect(readFileSync(`${ROOT}/profiles/profile.schema.json`, "utf8")).toBe(schemaText());
  });
  it("refuses what it can't build or must not allow", () => {
    const bad = (p: object, re: RegExp) => expect(profileErrors({ ...ok, ...p }, brand).join("\n")).toMatch(re);
    bad({ platforms: [] }, /at least one/);
    bad({ platforms: ["windows"] }, /platforms/);
    bad({ nope: 1 }, /nope|Unrecognized/);
    bad({ name: "Bad Name" }, /name/);
    bad({ features: { natives: ["laser"] } }, /natives/);
    bad({ features: { sync: ["carrier-pigeon"] } }, /sync/);
    bad({ limits: { storageMB: -1 } }, /storageMB/);
    bad({ controls: { deny: ["everything"] } }, /deny/);
    bad({ controls: { solo: "notes", lock: "notes" } }, /solo or lock/);
    bad({ apps: { starters: ["x"], allow: ["y"] } }, /starter x/);
    bad({ branding: { id: "dev.utopia.app", macId: "dev.utopia.app" } }, /macId/);
    bad({ branding: { scheme: "https" } }, /scheme/);
    bad({ extensions: { billing: { apiToken: "x" } } }, /no secret/);
    bad({ extensions: { oauth: { nested: { clientSecret: "x" } } } }, /no secret/);
    bad({ extensions: { telemetry: {} } }, /extensions/);
    expect(profileErrors({ ...ok, extensions: { oauth: { clientId: "public-id" }, "x-mine": 1 } }, brand)).toEqual([]);
  });
  it("a profile can only lock a permission off: there is no way to grant one, or to drop signing", () => {
    expect(Object.keys(profileSchema.shape.controls.unwrap().shape)).not.toContain("grant");
    expect(JSON.stringify(profileSchema.shape)).not.toMatch(/signing|encrypt|unsigned/i);
  });
});

describe("what a profile turns into", () => {
  it("full changes nothing; family drops plugins, leaves libraries out and denies what its phone features need", () => {
    const full = planOf(preset("full"), brand);
    expect(full).toMatchObject({ drop: [], stub: [], brand });
    expect(full.manifest.features).toEqual({});
    const fam = planOf(preset("family"), brand);
    expect(fam.drop).toContain("react-native-ble-plx");
    expect(fam.drop).not.toContain("expo-camera");
    expect(fam.stub).toEqual(expect.arrayContaining(["nostr-tools", "react-native-nfc-manager"]));
    expect(fam.manifest.controls.deny).toEqual(expect.arrayContaining(["bluetooth", "nfc", "health", "location", "biometrics"]));
    expect(fam.manifest.controls.sources).toEqual([]);
    expect(fam.brand.bundle).toMatchObject({ starters: ["my-day", "habits", "notes"], hide: expect.arrayContaining(["create", "chat"]) });
  });
  it("branding and extensions pass through; the summary names what is in and out", () => {
    const p: Profile = { ...ok, branding: { name: "Mine", id: "com.example.mine" }, extensions: { oauth: { clientId: "abc" } }, features: { ai: ["claude"] } };
    const plan = planOf(p, brand);
    expect(plan.brand).toMatchObject({ name: "Mine", id: "com.example.mine", scheme: brand.scheme });
    expect(plan.manifest.extensions).toEqual({ oauth: { clientId: "abc" } });
    expect(summary(p, plan).join("\n")).toMatch(/ai\s+in: claude; out: openai, gemini/);
  });
  it("fileKB, bridgeKB, locale and relay: valid, invalid, tighten-only", () => {
    const good: Profile = { ...ok, limits: { egress: ["r.example"], fileKB: 100, bridgeKB: 50 }, controls: { relays: ["r.example"] }, branding: { locale: "fr", relay: "r.example" } }; // a bare host is an https address in the app: sharing and sync take no other
    expect(profileErrors(good, brand)).toEqual([]);
    const plan = planOf(good, brand);
    expect(plan.manifest.limits).toMatchObject({ fileKB: 100, bridgeKB: 50 });
    expect(plan.manifest.defaults).toEqual({ locale: "fr", relay: "https://r.example" });
    expect(plan.brand).not.toHaveProperty("locale"); expect(plan.brand).not.toHaveProperty("relay");
    expect(summary(good, plan).join("\n")).toMatch(/defaults\s+locale fr; relay https:\/\/r\.example/);
    expect(planOf(ok, brand).manifest).not.toHaveProperty("defaults");
    const bad = (p: object, re: RegExp) => expect(profileErrors({ ...ok, ...p }, brand).join("\n")).toMatch(re);
    bad({ limits: { fileKB: 4097 } }, /can only lower/);
    bad({ limits: { bridgeKB: 1025 } }, /can only lower/);
    bad({ limits: { fileKB: 0 } }, /fileKB/);
    bad({ branding: { locale: "xx" } }, /locale xx is not a language/);
    bad({ branding: { relay: "r.example" }, controls: { relays: ["other.example"] } }, /relay r\.example must be in controls\.relays/);
    bad({ branding: { relay: "r.example" }, limits: { egress: [] } }, /relay r\.example must be in limits\.egress/);
  });
  it("each platform has its steps; shared ones run once", () => {
    const all = steps(["web", "mac-dmg", "android-apk", "android-aab"]);
    expect(all.filter((s: { args: string[] }) => s.args.includes("export")).length).toBe(1);
    expect(all.filter((s: { args: string[] }) => s.args[0] === "scripts/release-android.sh").length).toBe(1);
    expect(all.find((s: { args: string[] }) => s.args[0] === "scripts/mac.sh")?.env).toEqual({ WEB: "dist" });
  });
});

describe("the command", () => {
  let dir: string, here: string;
  beforeEach(() => {
    here = process.cwd();
    dir = mkdtempSync(join(tmpdir(), "custom-"));
    cpSync(`${ROOT}/brand.json`, join(dir, "brand.json"));
    process.chdir(dir);
  });
  afterEach(() => process.chdir(here));

  it("a dry run of every preset prints the plan and builds and writes nothing", () => {
    for (const n of PRESETS) {
      const out: string[] = [];
      build({ profile: preset(n), dry: true, exec: () => { throw new Error("built"); }, log: (s: string) => out.push(s) });
      expect(out.join("\n"), n).toMatch(/dry run: \d+ steps/);
      expect(out.join("\n")).toMatch(/profile\s+/);
    }
    expect(readdirSync(dir)).toEqual(["brand.json"]);
  });
  it("an invalid profile stops before anything runs", () => {
    expect(() => build({ profile: { ...ok, platforms: [] } as never, dry: true, log: () => undefined })).toThrow(/at least one/);
  });
  it("builds with the profile's environment and brand, signs the manifest, and puts brand.json back", () => {
    const k = keygen(), seen: { env: Record<string, string>; brand: string }[] = [];
    const p: Profile = { ...preset("family"), platforms: ["web"], branding: { name: "Fam" } };
    const out = build({ profile: p, secret: k.secret, log: () => undefined, exec: (_c: string, a: string[], env: Record<string, string>) => { if (a.includes("export")) { mkdirSync("dist"); writeFileSync("dist/index.html", "<html>"); } seen.push({ env, brand: readFileSync("brand.json", "utf8") }); return 0; } });
    expect(seen.length).toBe(2);
    expect(JSON.parse(seen[0].brand).name).toBe("Fam");
    expect(JSON.parse(seen[0].env.UTOPIA_DROP)).toContain("react-native-ble-plx");
    expect(seen[0].env.UTOPIA_STUB).toContain("nostr-tools");
    const m = JSON.parse(seen[0].env.EXPO_PUBLIC_UTOPIA_BUILD);
    expect(verify(m)).toBe(k.key);
    expect(JSON.parse(readFileSync("brand.json", "utf8")).name).toBe(brand.name); // original back
    expect(existsSync("brand.json.custom-build-original")).toBe(false);
    expect(JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"))).toEqual(m);
    const list = readFileSync(join(out, "SHA256SUMS"), "utf8");
    expect(list).toMatch(/^[0-9a-f]{64} {2}web\/index\.html$/m);
    expect(list).toMatch(/manifest\.json/);
    expect(sums(out)).toBe(list);
    const sig = JSON.parse(readFileSync(join(out, "SHA256SUMS.sig.json"), "utf8"));
    expect(verify(sig)).toBe(k.key);
  });
  it("a Mac build takes only its own app, not another brand's beside it", () => {
    const k = keygen(), out = build({ profile: { ...preset("family"), platforms: ["mac-dmg"] }, secret: k.secret, log: () => undefined, exec: () => {
      const name = JSON.parse(readFileSync("brand.json", "utf8")).name as string;
      for (const n of [name, "Other"]) { mkdirSync(`dist-mac/${n}.app`, { recursive: true }); writeFileSync(`dist-mac/${n}.app/x`, n); writeFileSync(`dist-mac/${n}.dmg`, n); }
      return 0;
    } }), text = readFileSync(join(out, "SHA256SUMS"), "utf8");
    expect(text).toMatch(/mac\/.*\.dmg/);
    expect(text).not.toContain("Other");
  });
  it("built again, the folder holds and lists only what this build made", () => {
    const k = keygen(), go = () => build({ profile: { ...preset("family"), platforms: ["web"] }, secret: k.secret, log: () => undefined, exec: (_c: string, a: string[]) => { if (a.includes("export")) { mkdirSync("dist", { recursive: true }); writeFileSync("dist/index.html", "<html>"); } return 0; } });
    writeFileSync(join(go(), "Old.apk"), "an earlier build");
    expect(readFileSync(join(go(), "SHA256SUMS"), "utf8")).not.toContain("Old.apk");
  });
  it("a failed step still puts brand.json back, and a leftover original stops the next build", () => {
    const k = keygen();
    expect(() => build({ profile: ok, secret: k.secret, log: () => undefined, exec: () => 1 })).toThrow(/failed/);
    expect(JSON.parse(readFileSync("brand.json", "utf8")).name).toBe(brand.name);
    writeFileSync("brand.json.custom-build-original", "{}");
    expect(() => build({ profile: ok, secret: k.secret, log: () => undefined, exec: () => 0 })).toThrow(/stopped before/);
    expect(readFileSync("brand.json.custom-build-original", "utf8")).toBe("{}"); // nothing of yours is overwritten
  });
  it("reads the signing key from a file, never an env value, and says so when it is missing", async () => {
    const { secretKey } = await import("../scripts/custom.mts" as string);
    const f = join(dir, "k"); writeFileSync(f, `${keygen().secret}\n`); chmodSync(f, 0o600);
    vi.stubEnv("UTOPIA_BUILD_KEY", f);
    expect(secretKey()).toMatch(/^[0-9a-f]{64}$/);
    vi.stubEnv("UTOPIA_BUILD_KEY", join(dir, "nope"));
    expect(() => secretKey()).toThrow(/no file/);
    vi.unstubAllEnvs();
  });
});

describe("the bundle", () => {
  it("leaves a library out when the profile does (web, Metro, nostr-tools)", () => {
    const script = `const M=require("metro");(async()=>{const c=await M.loadConfig({config:"${ROOT}/metro.config.js"},{});c.reporter={update(){}};const r=await M.runBuild(c,{entry:"packages/sync/nostr.ts",platform:"web",dev:false,minify:true,out:process.argv[1],sourceMap:false});console.log(r.code.length+" "+r.code.includes("leaves that feature out"))})()`;
    const size = (stub: string) => { const [n, hit] = execFileSync("node", ["-e", script, join(tmpdir(), `b-${stub || "on"}.js`)], { cwd: ROOT, env: { ...process.env, UTOPIA_STUB: stub }, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split(" "); return { n: Number(n), hit: hit === "true" }; };
    const on = size(""), off = size("nostr-tools");
    expect(on.hit).toBe(false);
    expect(off.hit).toBe(true);
    expect(off.n).toBeLessThan(on.n * 0.8); // the library is gone from the bundle, not hidden
  }, 600_000); // a cold Metro bundle of the whole app: measured 200 s+ on an idle M-series Mac (2026-12-21)
});

describe("the app enforces its manifest", () => {
  const use = async (p: Profile | null, tamper = false) => {
    vi.resetModules();
    const { sign } = await import("@utopia/spec/sign");
    if (p) {
      const s = sign(planOf(p, brand).manifest, keygen().secret) as unknown as Record<string, unknown>;
      if (tamper) (s.limits as Record<string, unknown>).maxApps = 99;
      vi.stubEnv("EXPO_PUBLIC_UTOPIA_BUILD", JSON.stringify(s));
    } else vi.stubEnv("EXPO_PUBLIC_UTOPIA_BUILD", "");
    store.clear();
    return { b: await import("@utopia/net/build"), pol: await import("@utopia/net/egress"), perms: await import("@utopia/runtime/perms"), ai: await import("@utopia/ai/ai"), routes: await import("@utopia/sync/net/race"), dev: await import("@utopia/device/device"), conns: await import("@utopia/runtime/connectors"), bundle: await import("@utopia/device/bundle"), strings: await import("../src/shell/strings") };
  };
  afterEach(() => vi.unstubAllEnvs());
  it("a build's fileKB and bridgeKB only lower the stock limits", async () => {
    const { b } = await use({ ...ok, limits: { fileKB: 1, bridgeKB: 1 } });
    expect(b.limit("fileKB")).toBe(1); expect(b.limit("bridgeKB")).toBe(1);
    const { checkV1: check } = await import("./support/v1");
    const { answer } = await import("@utopia/runtime/bridge");
    const app = compile(JSON.parse(readFileSync(`${ROOT}/apps/notes.utopia.json`, "utf8")));
    expect(check(app).join("\n")).toMatch(/the limit is 1 KB/);
    expect(JSON.parse((await answer(null, JSON.stringify({ utopia: 1, id: 7, pad: "x".repeat(2048) })))!)).toMatchObject({ id: 7, ok: false, error: expect.stringMatching(/too big/) });
    await use(null); expect((await import("@utopia/net/build")).limit("fileKB")).toBeUndefined();
  });

  it("a build's locale and relay are what a new install starts with; the person's own choice wins; a stock build is unchanged", async () => {
    const mine: Profile = { ...ok, branding: { locale: "fr", relay: "https://r.example" } };
    const on = await use(mine);
    expect(on.strings.lang()).toBe("fr"); // the build's language beats the phone's (German)
    expect(on.bundle.defaultRelay()).toBe("https://r.example");
    store.set(on.strings.LANG_KEY, "hi"); on.strings.setLang("hi"); // a choice in Settings
    expect(on.strings.lang()).toBe("hi");
    expect(on.bundle.defaultRelay()).toBe("https://r.example"); // the relay is only a default: callers read the stored choice first
    const stock = await use(null);
    expect(stock.strings.lang()).toBe("de"); // a stock build follows the phone
    expect(stock.bundle.defaultRelay()).toBe("");
    const none = await use({ ...ok, limits: { maxApps: 3 } });
    expect(none.strings.lang()).toBe("de"); expect(none.b.manifest()).not.toHaveProperty("defaults");
  });

  it("a stock build limits nothing", async () => {
    const { b, perms, ai } = await use(null);
    expect(b.manifest()).toBeNull();
    expect(b.about()).toBeNull();
    expect(b.has("ai", "claude")).toBe(true);
    expect(b.appAllowed("anything")).toBe(true);
    expect(perms.checkNative("a", "scan")).toBeNull();
    expect(ai.client("sk-ant-x")).not.toBeNull();
  });
  it("features left out stay off: AI providers, sync transports, connectors, phone permissions", async () => {
    const { pol, perms, ai, routes, conns } = await use({ ...ok, features: { ai: ["claude"], sync: ["relay"], connectors: ["github"], natives: ["camera"] } });
    expect(ai.client("sk-ant-x")).not.toBeNull();
    expect(ai.client("sk-x")).toBeNull(); // OpenAI left out
    expect(ai.client("", "m", "device")).toBeNull();
    expect(ai.client("k", "m", "https://my.ai/v1")).toBeNull();
    const tried: string[] = [];
    const run = Object.fromEntries(["nearby", "relay", "nostr", "folder"].map((r) => [r, () => (tried.push(r), Promise.resolve(false))]));
    await routes.climbRace(["nearby", "relay", "nostr", "folder"], run);
    expect(tried).toEqual(["relay"]);
    conns.setBuiltIns({ github: { id: "github", name: "GitHub", base: "https://api.github.com", auth: { type: "none" }, ops: {} } as never, notion: { id: "notion", name: "Notion", base: "https://api.notion.com", auth: { type: "none" }, ops: {} } as never });
    expect((await conns.usesOf("a", ["github", "notion"])).map((u: { key: string }) => u.key)).toEqual(["github"]);
    expect(pol.permAllowed("bluetooth")).toBe(false);
    expect(perms.checkNative("a", "bleScan")).toMatch(/turned it off/);
    expect(pol.permAllowed("camera")).toBe(true);
  });
  it("limits apply: egress, AI per day, actions per run, app data size, app count, allowed apps, catalogs, relays", async () => {
    const { b, dev, pol } = await use({ ...ok, apps: { allow: ["notes", "habits"] }, limits: { egress: ["good.example"], aiPerDay: 2, maxApps: 1, storageMB: 1, actionsPerRun: 7 }, controls: { sources: ["apps.good.example"], relays: ["relay.good.example"] } });
    const real = vi.fn(async () => new Response("ok")); globalThis.fetch = real as never;
    const fetch = (await import("@utopia/net/fetch")).netFetch("t");
    await expect(fetch("https://good.example/x")).resolves.toBeTruthy();
    await expect(fetch("https://api.good.example/x")).resolves.toBeTruthy();
    await expect(fetch("https://evil.example/x")).rejects.toThrow(/doesn.t allow reaching evil\.example/);
    await expect(fetch("/catalog/index.json")).resolves.toBeTruthy(); // the page's own files are not "the network"
    expect(b.aiUsed()).toBe(true); expect(b.aiUsed()).toBe(true); expect(b.aiUsed()).toBe(false);
    expect(b.limit("actionsPerRun")).toBe(7);
    expect(pol.sourceAllowed("https://apps.good.example/i.json")).toBe(true);
    expect(pol.sourceAllowed("https://x.net/i.json")).toBe(false);
    expect(pol.relayAllowed("https://relay.good.example")).toBe(true);
    expect(pol.relayAllowed("https://other.net")).toBe(false);
    store.set("utopia:sources", JSON.stringify(["https://apps.good.example/i.json", "https://x.net/i.json"]));
    expect(dev.library.sources()).toEqual(["https://apps.good.example/i.json"]);
    const load = (id: string) => compile(JSON.parse(readFileSync(`${ROOT}/apps/${id}.utopia.json`, "utf8"))), habits = load("habits"), notes = load("notes"), other = load("money");
    expect(() => dev.library.install(other)).toThrow(/allows only the apps it lists/);
    dev.library.install(habits);
    expect(() => dev.library.install(notes)).toThrow(/at most 1 apps/);
    dev.library.install(habits); // an update of what is installed still works
    dev.write("utopia:data:habits", { big: "x".repeat(2 * 1048576) });
    expect(store.get("utopia:data:habits")).toBeUndefined(); // refused, nothing half-written
    dev.write("utopia:data:habits", { small: 1 });
    expect(store.get("utopia:data:habits")).toBe('{"small":1}');
  });
  it("shows what the build allows, and says when the manifest was changed", async () => {
    const good = await use({ ...ok, name: "family", features: { ai: [] }, limits: { maxApps: 3 }, controls: { deny: ["sms"] } });
    const a = good.b.about()!;
    expect(a.name).toBe("family");
    expect(a.lines.join("\n")).toMatch(/signed [0-9A-F]{4}·[0-9A-F]{4}/);
    expect(a.lines.join("\n")).toMatch(/AI: none/);
    expect(a.lines.join("\n")).toMatch(/maxApps 3/);
    expect(a.lines.join("\n")).toMatch(/no sms/);
    const bad = await use({ ...ok, limits: { maxApps: 3 } }, true);
    expect(bad.b.about()!.lines[0]).toBe("signature does not match");
    expect(bad.b.limit("maxApps")).toBe(99); // what it says is applied as written; it can only restrict
  });
  it("Settings › Diagnostics lists it", async () => {
    await use({ ...ok, name: "family", features: { ai: [] } });
    const { diagnostics } = await import("../src/shell/sys/diagnostics");
    const s = diagnostics.state!() as unknown as { custom: { text: string }[] };
    expect(s.custom[0].text).toMatch(/Custom build: family/);
    await use(null);
    expect((await import("../src/shell/sys/diagnostics")).diagnostics.state!()).toMatchObject({ custom: [] });
  });
});
