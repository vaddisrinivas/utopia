// The brand file's shape and its check: no imports, so app.config.ts (run by Node directly) can load it too.

export type Brand = {
  /** The name on the home screen, the window and the installed web app. */
  name: string;
  /** Expo's project slug. */
  slug: string;
  /** iOS bundle id and Android package, reverse-DNS: com.example.app */
  id: string;
  /** The Mac app's bundle id. */
  macId: string;
  /** Links into the app: <scheme>://run/…, <scheme>://oauth. Lowercase letters, digits, + . - */
  scheme: string;
  /** The web app's custom domain (a CNAME on GitHub Pages), or "" for <owner>.github.io/<repo>. */
  domain: string;
  /** owner/name on GitHub: help links, releases, the apps branch. */
  repo: string;
  /** App catalog links every new install starts with (Settings › App sources). */
  sources: string[];
  /** Google OAuth client ids per platform (public: sign-in uses PKCE, no secret). Baked in, Google Drive connects in one tap. */
  google: { web: string; ios: string; android: string };
  /** Client ids for connectors whose sign-in says clientId "ask": connector id → your OAuth app's client id. */
  connectors: Record<string, string>;
  /** Expo project id for push from outside (empty: push stays off). */
  pushProjectId: string;
  /** What a new install starts with. All optional; empty keeps Utopia's defaults. */
  bundle?: Bundle;
};

export const HIDEABLE = ["create", "chat", "discover"] as const;

export type Bundle = {
  /** App ids on the home screen at first run (from apps/), instead of Utopia's starter set. */
  starters?: string[];
  /** Open as this one app, with its name, icon and colour: a single-app product. Settings › Show as one app undoes it. */
  solo?: string;
  /** Lock to this one app at first run, a kiosk (Settings › One app only sets an exit code). */
  lock?: string;
  /** Leave these out of the app: "create" (make apps with AI), "chat" (Ask across your apps), "discover" (get more apps). */
  hide?: (typeof HIDEABLE)[number][];
  /** A default AI server, no key: an OpenAI-style endpoint you run (Ollama, LiteLLM, a company gateway). */
  ai?: { url?: string; model?: string };
  /** The sync relay new installs fill in (Settings › Storage › Advanced). */
  relay?: string;
};

const ID = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i, SCHEME = /^[a-z][a-z0-9+.-]*$/, DOMAIN = /^([a-z0-9-]+\.)+[a-z]{2,}$/i, REPO = /^[\w.-]+\/[\w.-]+$/;
const RESERVED = ["http", "https", "file", "mailto", "tel", "sms", "data", "javascript", "about", "content", "intent", "exp"];

/** What's wrong with a brand file, as sentences; empty when it's fine. */
export function brandErrors(b: Partial<Brand>): string[] {
  const out: string[] = [], str = (k: keyof Brand) => typeof b[k] === "string" && (b[k] as string).trim() !== "";
  if (!str("name")) out.push("name: the app's name is missing");
  if (!str("slug") || !/^[a-z0-9-]+$/.test(b.slug!)) out.push("slug: lowercase letters, digits and dashes");
  if (!str("id") || !ID.test(b.id!)) out.push("id: a reverse-DNS id like com.example.app");
  if (!str("macId") || !ID.test(b.macId!)) out.push("macId: a reverse-DNS id like com.example.mac");
  if (str("id") && b.id === b.macId) out.push("macId: must differ from id");
  if (!str("scheme") || !SCHEME.test(b.scheme!) || RESERVED.includes(b.scheme!)) out.push("scheme: lowercase, starts with a letter, not a reserved one like https");
  if (typeof b.domain !== "string" || (b.domain !== "" && !DOMAIN.test(b.domain))) out.push('domain: a host like apps.example.com, or "" for GitHub Pages');
  if (!str("repo") || !REPO.test(b.repo!)) out.push("repo: owner/name on GitHub");
  if (!Array.isArray(b.sources) || b.sources.some((s) => typeof s !== "string" || !/^https:\/\//.test(s))) out.push("sources: a list of https links");
  if (!b.google || ["web", "ios", "android"].some((k) => typeof (b.google as Record<string, unknown>)[k] !== "string")) out.push("google: { web, ios, android } client ids (\"\" for none)");
  if (!b.connectors || typeof b.connectors !== "object" || Object.values(b.connectors).some((v) => typeof v !== "string" || !v)) out.push("connectors: connector id → client id");
  if (typeof b.pushProjectId !== "string") out.push('pushProjectId: an Expo project id, or ""');
  const n = b.bundle, app = (x: unknown) => x === undefined || (typeof x === "string" && /^[a-z0-9-]*$/.test(x)), url = (x: unknown) => x === undefined || x === "" || (typeof x === "string" && /^https?:\/\/\S+$/.test(x));
  if (n !== undefined) {
    if (typeof n !== "object" || n === null) out.push("bundle: an object");
    else {
      if (n.starters !== undefined && (!Array.isArray(n.starters) || !n.starters.every((x) => typeof x === "string" && /^[a-z0-9-]+$/.test(x)))) out.push("bundle.starters: app ids like [\"notes\", \"habits\"]");
      if (!app(n.solo)) out.push("bundle.solo: an app id");
      if (!app(n.lock)) out.push("bundle.lock: an app id");
      if (n.solo && n.lock) out.push("bundle: pick solo or lock, not both");
      if (n.hide !== undefined && (!Array.isArray(n.hide) || n.hide.some((h) => !HIDEABLE.includes(h)))) out.push(`bundle.hide: any of ${HIDEABLE.join(", ")}`);
      if (n.ai !== undefined && (typeof n.ai !== "object" || !url(n.ai.url) || (n.ai.model !== undefined && typeof n.ai.model !== "string"))) out.push("bundle.ai: { url: an http(s) link, model: a name }");
      if (!url(n.relay)) out.push("bundle.relay: an http(s) link");
    }
  }
  return out;
}

