// The build profile: one JSON file in profiles/ that says what a custom build is (docs/guide/custom-builds.md). This file is the whole
// contract: the schema (profiles/profile.schema.json is made from it), the feature registry, and how a profile turns into what a build
// needs (a brand.json overlay, config plugins to drop, libraries to leave out, and the manifest the app enforces, packages/runtime/build.ts).
// A profile can only take things away or add declared options: nothing here can switch off signing, encryption or the permission gate.
// Run by tsx (scripts/custom.mts) and tests; app.config.ts and metro.config.js only read the environment the CLI sets.
import { z } from "zod";
import { brandErrors, type Brand } from "../packages/util/brandErrors";
import { ROUTES } from "../packages/sync/routes";
import { CAP_BUILD } from "../packages/capabilities";
import { LIMITS, PERMISSIONS } from "../packages/spec/src/format";
import { LANGUAGES } from "../src/shell/strings/tables";
import { hostOf, type Manifest } from "@utopia/net/build";

export const PLATFORMS = ["android-apk", "android-aab", "mac-dmg", "ios", "web"] as const;
/** The AI providers a build can include: a key's prefix picks one (ai.ts), `device` is the browser's own model, `custom` any server address. */
export const AI = ["claude", "openai", "gemini", "openrouter", "device", "custom"] as const;
/** Phone features: the config plugins that ask the OS for them (dropped when left out, so the permission text is gone too), the libraries left out of the bundle, and the permission an app needs to use it. */
export const NATIVES: Record<string, { plugins: string[]; stub?: string[]; perm?: string }> = {
  ble: { plugins: ["react-native-ble-plx"], stub: ["react-native-ble-plx"], perm: "bluetooth" },
  nfc: { plugins: ["react-native-nfc-manager"], stub: ["react-native-nfc-manager"], perm: "nfc" },
  health: { plugins: ["@kingstinct/react-native-healthkit", "react-native-health-connect"], stub: ["@kingstinct/react-native-healthkit", "react-native-health-connect"], perm: "health" },
  voice: { plugins: ["expo-speech-recognition", "./plugins/voice.js"], stub: ["expo-speech-recognition"] },
  widgets: { plugins: ["expo-widgets", "./plugins/surfaces.js"] },
  nearby: { plugins: ["./plugins/nearby.js"] },
  location: { plugins: ["expo-location"], perm: "location" },
  contacts: { plugins: ["expo-contacts"], perm: "contacts" },
  calendar: { plugins: ["expo-calendar"], perm: "calendar" },
  camera: { plugins: ["expo-camera"], perm: "camera" },
  biometrics: { plugins: ["expo-local-authentication"], perm: "biometrics" },
  ...CAP_BUILD, // a building block's own entry (packages/capabilities/<name>/manifest.ts)
};
/** Sync transports and the libraries only they use. */
const SYNC_STUB: Record<string, string[]> = { nostr: ["nostr-tools"] };

const strs = (m: string) => z.array(z.string().min(1), m);
const pick = <T extends readonly [string, ...string[]]>(xs: T, what: string) => z.array(z.enum(xs, `${what}: one of ${xs.join(", ")}`)).describe(`${what}: only these are in the build; leave the key out for all`);
// Secrets never ride in a profile (it is copied into the app): extensions hold public settings, like OAuth client ids.
const SECRET = /secret|password|passwd|token|private|apikey|api_key/i;
const noSecrets = (v: unknown): boolean => !v || typeof v !== "object" || Object.entries(v).every(([k, x]) => !SECRET.test(k) && noSecrets(x));
const host = z.string().min(1).regex(/^[^\s/]+$|^https?:\/\/\S+$/, "a host like example.com or an http(s) link");

export const profileSchema = z.strictObject({
  $schema: z.string().optional(),
  name: z.string().regex(/^[a-z][a-z0-9-]*$/, "name: lowercase letters, digits and dashes").describe("The profile's name: it names the output folder and shows in Settings › Diagnostics."),
  description: z.string().optional(),
  platforms: z.array(z.enum(PLATFORMS)).min(1, "platforms: pick at least one").describe("What to build. Windows isn't supported yet."),
  features: z.strictObject({
    natives: pick(Object.keys(NATIVES) as [string, ...string[]], "natives").optional(),
    connectors: strs("connectors: ids like github").describe("Connector ids that work (built-in or your own servers); [] = none").optional(),
    sync: pick(ROUTES as readonly [string, ...string[]], "sync").optional(),
    ai: pick(AI, "ai").optional(),
  }).optional(),
  apps: z.strictObject({
    starters: strs("starters: app ids").describe("App ids on the home screen at first run (brand.json bundle.starters)").optional(),
    allow: strs("allow: app ids").describe("Only these apps can be installed; the shell's own apps are always there").optional(),
  }).optional(),
  limits: z.strictObject({
    egress: z.array(host).describe("Hosts the app may reach (and their subdomains); everything else is refused. [] = no network").optional(),
    storageMB: z.number().int().positive().describe("Most one app's data may hold, in MB").optional(),
    maxApps: z.number().int().positive().describe("Most apps that can be installed").optional(),
    aiPerDay: z.number().int().min(0).describe("Most AI requests a day; 0 = none").optional(),
    actionsPerRun: z.number().int().positive().describe("Most steps one run of an app's actions may take").optional(),
    fileKB: z.number().int().positive().max(LIMITS.fileKB, `fileKB: a build can only lower the ${LIMITS.fileKB} KB app file limit`).describe("Largest app file, in KB; can only be lower than the stock limit").optional(),
    bridgeKB: z.number().int().positive().max(LIMITS.bridgeKB, `bridgeKB: a build can only lower the ${LIMITS.bridgeKB} KB bridge message limit`).describe("Largest message an embedded page may send, in KB; can only be lower than the stock limit").optional(),
  }).optional(),
  controls: z.strictObject({
    deny: z.array(z.enum(PERMISSIONS)).describe("Permissions no app can use. A profile can lock one off, never on: the permission prompt stays").optional(),
    relays: z.array(host).describe("Sync relays that may be used; absent = any").optional(),
    sources: z.array(host).describe("App catalogs that may be added; absent = any").optional(),
    hide: z.array(z.string()).describe("Screens left out (brand.json bundle.hide)").optional(),
    solo: z.string().describe("Open as this one app (brand.json bundle.solo)").optional(),
    lock: z.string().describe("Kiosk: locked to this one app (brand.json bundle.lock)").optional(),
  }).optional(),
  branding: z.strictObject({
    name: z.string(), slug: z.string(), id: z.string(), macId: z.string(), scheme: z.string(), domain: z.string(), repo: z.string(),
    google: z.strictObject({ web: z.string(), ios: z.string(), android: z.string() }), pushProjectId: z.string(),
    locale: z.string().describe("The language the app opens in (a code like fr); the person's own choice still wins"), relay: host.describe("The sync relay a new install starts with; must be one the build allows"),
  }).partial().describe("brand.json fields for this build; ids (OAuth, push) are never in the repo and stay optional").optional(),
  extensions: z.record(z.string().regex(/^(billing|oauth|x-[a-z0-9-]+)$/, "extensions: billing, oauth or x-<name>"), z.unknown()).refine(noSecrets, "extensions: no secret, password, token or private-key fields; they are copied into the app")
    .describe("Reserved for 3.0 billing and OAuth sign-in. Public settings only.").optional(),
});
export type Profile = z.infer<typeof profileSchema>;

/** Everything wrong with a profile, as sentences; empty when it is fine. `brand` is the repo's brand.json, which branding is laid over. */
export function profileErrors(p: unknown, brand?: Brand): string[] {
  const r = profileSchema.safeParse(p);
  if (!r.success) return [...new Set(r.error.issues.map((i) => `${i.path.join(".") || "profile"}: ${i.message}`))];
  const { branding, controls, apps, limits } = r.data, out: string[] = [];
  if (brand) out.push(...brandErrors(brandOf(r.data, brand)));
  if (controls?.solo && controls.lock) out.push("controls: pick solo or lock, not both");
  for (const a of [controls?.solo, controls?.lock]) if (a && apps?.allow && !apps.allow.includes(a)) out.push(`controls: ${a} must be in apps.allow`);
  for (const a of apps?.starters ?? []) if (apps?.allow && !apps.allow.includes(a)) out.push(`apps: starter ${a} must be in apps.allow`);
  if (branding?.locale && !(branding.locale in LANGUAGES)) out.push(`branding: locale ${branding.locale} is not a language Utopia has (${Object.keys(LANGUAGES).join(", ")})`);
  const rel = branding?.relay;
  if (rel && controls?.relays && !controls.relays.some((x) => hostOf(x) === hostOf(rel))) out.push(`branding: relay ${rel} must be in controls.relays`);
  if (rel && limits?.egress && !limits.egress.some((x) => hostOf(x) === hostOf(rel))) out.push(`branding: relay ${rel} must be in limits.egress`);
  if (branding?.id && branding.id === (branding.macId ?? brand?.macId)) out.push("branding: macId must differ from id");
  return out;
}

/** The repo's brand.json with the profile's branding, starters and controls laid over (bundle.* are what the shell already reads). */
function brandOf(p: Profile, brand: Brand): Brand {
  const { locale: _l, relay: _r, ...own } = p.branding ?? {}, b = { ...brand, ...own, bundle: { ...brand.bundle } } as Brand & { bundle: NonNullable<Brand["bundle"]> };
  if (p.apps?.starters) b.bundle.starters = p.apps.starters;
  if (p.controls?.hide) b.bundle.hide = [...new Set([...(b.bundle.hide ?? []), ...p.controls.hide])];
  if (p.controls?.solo) b.bundle.solo = p.controls.solo;
  if (p.controls?.lock) b.bundle.lock = p.controls.lock;
  if (p.controls?.sources) b.sources = [];
  return b;
}

/** The names a feature group lists, and which of them the profile leaves out (all of them when the group is absent: nothing is left out). */
const left = (all: readonly string[], on?: string[]) => (on ? all.filter((x) => !on.includes(x)) : []);

/** What a build needs from a profile. `manifest` is unsigned: scripts/custom.mts signs it and the app reads it (packages/runtime/build.ts). */
export function planOf(p: Profile, brand: Brand) {
  const f = p.features ?? {}, offNatives = left(Object.keys(NATIVES), f.natives), offSync = left(ROUTES, f.sync), offAi = left(AI, f.ai);
  const drop = offNatives.flatMap((n) => NATIVES[n].plugins);
  const stub = [...new Set([...offNatives.flatMap((n) => NATIVES[n].stub ?? []), ...offSync.flatMap((s) => SYNC_STUB[s] ?? [])])];
  const deny = [...new Set([...(p.controls?.deny ?? []), ...offNatives.flatMap((n) => NATIVES[n].perm ?? [])])];
  const manifest: Manifest = {
    v: 1, name: p.name, ...(p.description && { about: p.description }),
    features: { ...(f.natives && { natives: f.natives }), ...(f.connectors && { connectors: f.connectors }), ...(f.sync && { sync: f.sync }), ...(f.ai && { ai: f.ai }) },
    ...(p.apps?.allow && { apps: p.apps.allow }), limits: p.limits ?? {}, controls: { ...(deny.length && { deny }), ...(p.controls?.relays && { relays: p.controls.relays }), ...(p.controls?.sources && { sources: p.controls.sources }) },
    ...(p.branding?.locale || p.branding?.relay ? { defaults: { ...(p.branding.locale && { locale: p.branding.locale }), ...(p.branding.relay && { relay: p.branding.relay.includes("://") ? p.branding.relay : `https://${p.branding.relay}` }) } } : {}),
    ...(p.extensions && { extensions: p.extensions }),
  };
  return { brand: brandOf(p, brand), drop, stub, manifest, out: { natives: offNatives, sync: offSync, ai: offAi } };
}
export type Plan = ReturnType<typeof planOf>;

/** The lines the CLI shows before building: what is in, what is out, limits, controls. */
export function summary(p: Profile, plan: Plan): string[] {
  const m = plan.manifest, l = m.limits, c = m.controls, f = m.features;
  const some = (xs: string[]) => (xs.length ? xs.join(", ") : "none");
  return [
    `profile      ${p.name}${p.description ? ` — ${p.description}` : ""}`,
    `platforms    ${p.platforms.join(", ")}`,
    `phone        in: ${some(f.natives ?? Object.keys(NATIVES))}; out: ${some(plan.out.natives)}`,
    `sync         in: ${some(f.sync ?? [...ROUTES])}; out: ${some(plan.out.sync)}`,
    `ai           in: ${some(f.ai ?? [...AI])}; out: ${some(plan.out.ai)}`,
    `connectors   ${f.connectors ? some(f.connectors) : "all"}`,
    `apps         ${m.apps ? `only ${some(m.apps)}` : "all"}${p.apps?.starters ? `; start with ${some(p.apps.starters)}` : ""}`,
    `limits       ${Object.keys(l).length ? Object.entries(l).map(([k, v]) => `${k} ${Array.isArray(v) ? some(v) : v}`).join("; ") : "none"}`,
    `defaults     ${m.defaults ? Object.entries(m.defaults).map(([k, v]) => `${k} ${v}`).join("; ") : "none"}`,
    `controls     ${[c.deny && `no ${c.deny.join("/")}`, c.relays && `relays ${c.relays.join("/") || "none"}`, c.sources && `catalogs ${c.sources.join("/") || "none"}`, p.controls?.hide && `hide ${p.controls.hide.join("/")}`, p.controls?.solo && `solo ${p.controls.solo}`, p.controls?.lock && `kiosk ${p.controls.lock}`].filter(Boolean).join("; ") || "none"}`,
    `bundle       ${plan.stub.length ? `libraries left out: ${plan.stub.join(", ")}` : "every library stays"}; ${plan.drop.length} config plugins dropped`,
    `signing      the manifest and SHA256SUMS are signed with your local key; store keys come from your environment (docs/guide/custom-builds.md)`,
  ];
}

/** profiles/profile.schema.json: the JSON Schema of a profile, made from the zod schema above (`npm run build:custom -- --write-schema`; a test keeps the file current). */
export const schemaText = () => `${JSON.stringify(z.toJSONSchema(profileSchema, { io: "input" }), null, 2)}\n`;
