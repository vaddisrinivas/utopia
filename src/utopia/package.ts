import { BASIC_COMPONENT_TYPES, MessageProcessor, basicFunctions, parsePointer, type CatalogSpec, type JsonObject, type ServerMessage } from "../a2ui";
import { utopiaFunctions } from "./functions";

/**
 * A Utopia package is one file: an A2UI v1.0 sample-shaped screen file (`name`, `description`, `messages`)
 * plus a `utopia` block that tells the local agent how to answer the app's events. Any A2UI renderer can show it.
 */
export type Op = Record<string, unknown>;
export type UtopiaMeta = {
  v: 1;
  id: string;
  icon?: string;
  color?: string;
  /** content hash set by the publisher; an app source's index compares it to spot updates */
  rev?: string;
  permissions?: Permission[];
  /** event name → ops run by the local agent */
  actions?: Record<string, Op[]>;
  /** web hosts the app may GET from with {"native":"fetch"} (subdomains included), shown at install */
  hosts?: string[];
  /** top-level data keys other apps may read (only with the person's consent) */
  shares?: string[];
  /** "<app-id>/<key>" of other apps' shared data, mounted read-only at /$apps/<app-id>/<key> */
  uses?: string[];
  /** data path → dynamic value, recomputed after every change */
  computed?: Record<string, unknown>;
  /** home-screen widget: up to 3 numbers from the app's data (pointers), `of` makes it a progress toward that number */
  widget?: { label: string; value: string; of?: string; unit?: string }[];
};
export type UtopiaPackage = { name: string; description: string; messages: ServerMessage[]; utopia: UtopiaMeta };

export const CATALOG_ID = "https://utopia.dev/catalog/v1";
export const UTOPIA_COMPONENTS = ["Stat", "Chart", "Progress"] as const;
/** Library-backed elements (src/renderer/kit.tsx). */
export const KIT_COMPONENTS = ["Glyph", "Plot", "Calendar", "Heatmap", "QR", "Markdown", "Lottie", "Embed", "Media", "Video", "Map", "Gradient", "Glass", "Confetti", "Countdown", "Carousel", "Avatar", "Badge", "Ring"] as const;
export const PERMISSIONS = ["ai", "share", "camera", "location", "notify", "web", "motion", "microphone", "contacts", "calendar", "biometrics", "files", "nfc", "flows"] as const;
export type Permission = (typeof PERMISSIONS)[number];
export const OPS = ["set", "add", "remove", "patch", "toggle", "inc", "move", "reset", "go", "back", "if", "each", "toast", "ask", "native"] as const;
export const NATIVE = {
  share: "share", haptic: null, clipboard: null, speak: null, battery: null, play: null, loop: null, dropFile: "files", call: null, sms: null, email: null,
  pickImage: "camera", scan: "camera", location: "location", heading: "location", notify: "notify", openUrl: "web", steps: "motion",
  dictate: "microphone", record: "microphone", pickContact: "contacts", addEvent: "calendar", unlock: "biometrics", pickFile: "files", fetch: "web", tool: null, shareFile: "share",
  paste: null, print: null, pdf: "share", awake: null, brightness: null, device: null, network: null, locale: null, navigate: null, settings: null,
  motion: "motion", pressure: "motion", events: "calendar", address: "location", badge: "notify", savePhoto: "camera", pickVideo: "camera", nfc: "nfc", folder: "files",
} as const;

/** The host's gate for every native call: declared permission, and for fetch an https URL on a declared host. Null = allowed. */
export function gate(meta: UtopiaMeta, kind: string, args: unknown): string | null {
  const need = NATIVE[kind as keyof typeof NATIVE];
  if (need === undefined) return `Unknown native ${kind}`;
  if (need && !(meta.permissions ?? []).includes(need)) return `needs a permission: ${need}`;
  if (kind !== "fetch") return null;
  let url: URL;
  try {
    url = new URL(String(isObj(args) ? args.url : args));
  } catch {
    return "fetch needs a full https:// URL";
  }
  const host = url.hostname;
  return url.protocol === "https:" && (meta.hosts ?? []).some((h) => host === h || host.endsWith(`.${h}`)) ? null : `can't reach ${host}: not in its hosts`;
}

export const utopiaCatalogSpec: CatalogSpec = {
  id: CATALOG_ID,
  components: new Set([...BASIC_COMPONENT_TYPES, ...UTOPIA_COMPONENTS, ...KIT_COMPONENTS]),
  functions: { ...basicFunctions, ...utopiaFunctions },
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const creates = (p: UtopiaPackage) => p.messages.flatMap((m) => ("createSurface" in m ? [m.createSurface] : []));
export const surfaces = (p: UtopiaPackage) => creates(p).map((s) => s.surfaceId);
export const initialData = (p: UtopiaPackage): JsonObject => Object.assign({}, ...creates(p).map((s) => s.dataModel ?? {}));

/** Parse + statically check a package. Throws with every problem found, so the AI can repair in one go. */
export function parsePackage(input: unknown): UtopiaPackage {
  const problems = check(input);
  if (problems.length) throw new Error(problems.slice(0, 20).join("\n"));
  return input as UtopiaPackage;
}

export function check(input: unknown): string[] {
  const out: string[] = [];
  if (!isObj(input)) return ["package must be a JSON object"];
  const p = input as UtopiaPackage;
  if (typeof p.name !== "string" || !p.name) out.push("name is required");
  if (typeof p.description !== "string") out.push("description is required");
  if (!isObj(p.utopia) || p.utopia.v !== 1 || typeof p.utopia.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(p.utopia.id))
    out.push('utopia must be {"v":1,"id":"kebab-id",...}');
  if (!Array.isArray(p.messages) || !p.messages.length) return [...out, "messages must be a non-empty A2UI message list"];
  if (out.length) return out;

  const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec], limits: { componentsPerSurface: 400 } });
  processor.process(p.messages).forEach((e) => out.push(`A2UI ${e.path ?? ""}: ${e.message}`));
  const ids = processor.surfaceIds();
  if (!ids.length) out.push("no createSurface message");
  const actions = isObj(p.utopia.actions) ? p.utopia.actions : {};
  (p.utopia.permissions ?? []).forEach((x) => PERMISSIONS.includes(x) || out.push(`unknown permission ${x}`));
  (p.utopia.uses ?? []).forEach((u) => /^[a-z0-9][a-z0-9-]*\/[A-Za-z0-9_]+$/.test(String(u)) || out.push(`uses: "${u}" must look like "food/meals"`));
  (p.utopia.hosts ?? []).forEach((h) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(String(h)) || out.push(`hosts: "${h}" must be a hostname like "openlibrary.org"`));
  if (p.utopia.hosts?.length && !(p.utopia.permissions ?? []).includes("web")) out.push('hosts need permission "web"');
  (p.utopia.shares ?? []).forEach((k) => /^[A-Za-z0-9_]+$/.test(String(k)) || out.push(`shares: "${k}" must be a top-level data key`));

  for (const id of ids) {
    const s = processor.getSurface(id)!;
    if (s.catalogId !== CATALOG_ID) out.push(`surface ${id}: catalogId must be "${CATALOG_ID}"`);
    if (!s.components.root) out.push(`surface ${id}: needs a component with id "root"`);
    for (const [cid, def] of Object.entries(s.components)) {
      const at = `surface ${id} component ${cid}`;
      const refs = [def.child, def.trigger, def.content, ...(Array.isArray(def.children) ? def.children : []), ...(Array.isArray(def.tabs) ? def.tabs.map((t) => (t as { child?: unknown }).child) : [])];
      if (isObj(def.children)) refs.push(def.children.componentId);
      refs.forEach((r) => r !== undefined && !(typeof r === "string" && s.components[r]) && out.push(`${at}: references missing component ${JSON.stringify(r)}`));
      const ev = isObj(def.action) && isObj(def.action.event) ? def.action.event.name : undefined;
      if (ev !== undefined && (typeof ev !== "string" || (!actions[ev] && ev !== "go" && ev !== "back"))) out.push(`${at}: event "${String(ev)}" has no utopia.actions entry`);
    }
  }
  for (const [name, ops] of Object.entries(actions)) { if (name === "go" || name === "back") out.push(`action ${name}: "${name}" is built in (navigation); pick another name`); checkOps(ops, `action ${name}`, ids, p.utopia.permissions ?? [], out); }
  for (const path of Object.keys(p.utopia.computed ?? {})) if (!parsePointer(path)?.length) out.push(`computed: bad path ${path}`);
  for (const w of p.utopia.widget ?? []) for (const ptr of [w?.value, w?.of]) if (ptr !== undefined && !parsePointer(ptr)?.length) out.push(`widget: bad path ${String(ptr)}`);
  return out;
}

function checkOps(ops: unknown, at: string, ids: string[], perms: string[], out: string[]) {
  if (!Array.isArray(ops)) return void out.push(`${at}: must be a list of ops`);
  ops.forEach((op, i) => {
    const kind = isObj(op) ? OPS.find((k) => k in op) : undefined;
    const where = `${at} op ${i}`;
    if (!kind) return void out.push(`${where}: unknown op ${JSON.stringify(op).slice(0, 80)}; use one of ${OPS.join(", ")}`);
    const target = (op as Op)[kind];
    if (["set", "add", "remove", "patch", "toggle", "inc", "reset"].includes(kind) && (typeof target !== "string" || (!target.includes("${") && !parsePointer(target)?.length)))
      out.push(`${where}: ${kind} needs an absolute data path like "/items"`);
    if (["set", "add", "remove", "patch", "toggle", "inc", "reset"].includes(kind) && String(target).startsWith("/$apps")) out.push(`${where}: /$apps is read-only (another app's data)`);
    if (kind === "go" && !ids.includes(target as string)) out.push(`${where}: go to unknown surface ${String(target)}`);
    if (kind === "if") ["then", "else"].forEach((b) => (op as Op)[b] !== undefined && checkOps((op as Op)[b], `${where} ${b}`, ids, perms, out));
    if (kind === "each") checkOps((op as Op).do, `${where} do`, ids, perms, out);
    if (kind === "ask" && !perms.includes("ai")) out.push(`${where}: ask needs permission "ai"`);
    if (kind === "native") {
      const need = NATIVE[target as keyof typeof NATIVE];
      if (need === undefined) out.push(`${where}: unknown native ${String(target)}; use ${Object.keys(NATIVE).join(", ")}`);
      else if (need && !perms.includes(need)) out.push(`${where}: native ${String(target)} needs permission "${need}"`);
    }
  });
}
