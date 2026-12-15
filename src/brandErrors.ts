// The brand file's shape and its check, as one zod schema: app.config.ts (run by Node directly) loads it too.
import { z } from "zod";

export const HIDEABLE = ["create", "chat", "discover"] as const;
const HIDE = /^(create|chat|discover|settings\/[a-z-]+|home\/[a-zA-Z]+|\/(?!settings|docs)[a-z][a-z/-]*)$/;
const RESERVED = ["http", "https", "file", "mailto", "tel", "sms", "data", "javascript", "about", "content", "intent", "exp"];
const SCHEME = "scheme: lowercase, starts with a letter, not a reserved one like https", AI = "bundle.ai: { url: an http(s) link, model: a name }";
const G = 'google: { web, ios, android } client ids ("" for none)';
const CRASH = "crash: { to: a GitHub issues/new link, a mailto:, or an https endpoint with key: the 64-hex public key reports are sealed to }";
/** A list whose every item passes `item`; one message for either failing. */
const list = <T extends z.ZodType>(item: T, m: string) => z.array(z.any(), m).refine((xs) => xs.every((x) => item.safeParse(x).success), m) as unknown as z.ZodArray<T>;
const id = (m: string) => z.string().regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i, m);
const app = (m: string) => z.string().regex(/^[a-z0-9-]*$/, m).optional();
/** "" or a string `re` matches. */
const blankOr = (re: RegExp, m: string) => z.string(m).refine((s) => s === "" || re.test(s), m);
const url = (m: string) => blankOr(/^https?:\/\/\S+$/, m).optional();

const schema = z.object({
  /** The name on the home screen, the window and the installed web app. */
  name: z.string().trim().min(1, "name: the app's name is missing"),
  /** Expo's project slug. */
  slug: z.string().regex(/^[a-z0-9-]+$/, "slug: lowercase letters, digits and dashes"),
  /** iOS bundle id and Android package, reverse-DNS; the Mac app's own. */
  id: id("id: a reverse-DNS id like com.example.app"),
  macId: id("macId: a reverse-DNS id like com.example.mac"),
  /** Links into the app: <scheme>://run/…, <scheme>://oauth. */
  scheme: z.string().regex(/^[a-z][a-z0-9+.-]*$/, SCHEME).refine((s) => !RESERVED.includes(s), SCHEME),
  /** The web app's custom domain (a CNAME on GitHub Pages), or "" for <owner>.github.io/<repo>. */
  domain: blankOr(/^([a-z0-9-]+\.)+[a-z]{2,}$/i, 'domain: a host like apps.example.com, or "" for GitHub Pages'),
  /** owner/name on GitHub: help links, releases, the apps branch. */
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/, "repo: owner/name on GitHub"),
  /** App catalog links every new install starts with (Settings › App sources). */
  sources: list(z.string().regex(/^https:\/\//), "sources: a list of https links"),
  /** Google OAuth client ids per platform (public: sign-in uses PKCE, no secret). */
  google: z.object({ web: z.string(G), ios: z.string(G), android: z.string(G) }, G),
  /** OneDrive and Dropbox app client ids for Backup (clouds.ts; public, PKCE). Missing: Settings asks for yours. */
  clouds: z.object({ onedrive: z.string().optional(), dropbox: z.string().optional() }).optional(),
  /** Expo project id for push from outside (empty: push stays off). */
  pushProjectId: z.string('pushProjectId: an Expo project id, or ""'),
  /** What a new install starts with (docs/guide/fork.md). All optional; empty keeps Utopia's defaults. */
  bundle: z.object({
    /** App ids on the home screen at first run, instead of Utopia's starter set. */
    starters: list(z.string().regex(/^[a-z0-9-]+$/), 'bundle.starters: app ids like ["notes", "habits"]').optional(),
    /** Open as this one app (Settings › Show as one app undoes it), or lock to it, a kiosk. */
    solo: app("bundle.solo: an app id"),
    lock: app("bundle.lock: an app id"),
    /** Leave these out of the app. */
    hide: list(z.string().regex(HIDE), `bundle.hide: any of ${HIDEABLE.join(", ")}, settings/<section>, home/<part> or a route like /find`).optional(),
    /** A named shell profile (packages/profiles/*.json) that leaves more out, like "slim". */
    profile: z.string().regex(/^[a-z][a-z-]*$/, "bundle.profile: a profile id like slim").optional(),
    /** A default AI server, no key: an OpenAI-style endpoint you run. */
    ai: z.object({ url: url(AI), model: z.string(AI).optional() }, AI).optional(),
    /** The sync relay new installs fill in. */
    relay: url("bundle.relay: an http(s) link"),
  }, "bundle: an object").refine((n) => !(n.solo && n.lock), "bundle: pick solo or lock, not both").optional(),
  /** Where crash reports go when a user sends one (packages/device/crash.ts): a GitHub new-issue link, a mailto:, or an https endpoint with `key`,
   *  the x25519 public key (hex) reports are sealed to. Missing: reports stay on the device. */
  crash: z.custom<{ to: string; key?: string }>((k) => !!crashKind(k), CRASH).optional(),
}).refine((b) => b.id !== b.macId, { message: "macId: must differ from id", path: ["macId"] });

export type Brand = z.infer<typeof schema>;
type Bundle = NonNullable<Brand["bundle"]>;

/** What's wrong with a brand file, as sentences; empty when it's fine. */
export function brandErrors(b: Partial<Brand>): string[] {
  const r = schema.safeParse(b);
  return r.success ? [] : [...new Set(r.error.issues.map((i) => i.message))];
}

/** What kind of place brand.json's `crash` sends reports to; null when it is none of them (an endpoint needs its key). */
export function crashKind(k: unknown): "github" | "mailto" | "endpoint" | null {
  const { to, key } = (k ?? {}) as { to?: unknown; key?: unknown };
  if (typeof to !== "string") return null;
  if (/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/new\/?$/.test(to)) return "github";
  if (/^mailto:[^?\s]+$/.test(to)) return "mailto";
  return /^https:\/\/\S+$/.test(to) && typeof key === "string" && /^[0-9a-f]{64}$/i.test(key) ? "endpoint" : null;
}

/** The address of the app-file schema for a spec major: the contract's published copy on this build's site. Every app file's `$schema`; fork:init rewrites them when the site changes. */
export const schemaUrlOf = (major: string, b: Pick<Brand, "domain" | "repo">) => `${b.domain ? `https://${b.domain}` : `https://${b.repo.split("/")[0]}.github.io/${b.repo.split("/")[1]}`}/contracts/app.file/v${major}.schema.json`;
