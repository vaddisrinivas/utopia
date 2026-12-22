import { slug as slugOf } from "@utopia/util/text";
const slug = (s: string) => slugOf(s, { fallback: "app" });
import { Platform } from "react-native";
import { contrast, theme } from "@utopia/theme/theme";
import { textMark } from "@utopia/blocks/mark";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { BRAND, link } from "@utopia/util/brand";

/**
 * Shown as one app: Utopia opens straight into one app and wears its name, colour and icon (the tab, the browser bar, Install, the app's top bar).
 * Not a lock (that's lock.ts, kiosk mode, which comes first when both are on): no code, and the app's ⋯ menu always has Open Utopia and Stop.
 * Per device, like the lock: it lives in this device's own storage and never syncs.
 */
const KEY = "utopia:solo";
/** The app's id with a copy of its name, icon and colour, so the page can wear them before the library loads (the web reads IndexedDB first). */
export type Solo = { app: string; name: string; icon?: string; color?: string };
const read = (): Solo | null => {
  try {
    const s = JSON.parse(globalThis.localStorage.getItem(KEY) ?? "null");
    return typeof s?.app === "string" && typeof s.name === "string" ? s : null;
  } catch {
    return null;
  }
};
const heard = new Set<() => void>();
const tell = () => heard.forEach((f) => f());
let shell = false; // "Open Utopia" from the app's menu: the whole shell, until you're back in the app

export const solo = read;
/** The app Utopia is shown as, if any. */
export const soloApp = () => read()?.app ?? null;
/** The id, when that app is installed (`has`): removed, Utopia is itself again (an Undo brings it back). */
export const soloLive = (has: (id: string) => unknown) => { const id = soloApp(); return id && has(id) ? id : null; };
/** The shell redraws when this changes. */
export const onSolo = (f: () => void) => (heard.add(f), () => void heard.delete(f));

/** From now on, on this device, Utopia opens as this app. Again with a renamed or recoloured app, the copy follows. */
export function showAsOne(p: UtopiaPackage) {
  const s: Solo = { app: p.utopia.id, name: p.name, icon: p.utopia.icon, color: p.utopia.color };
  if (JSON.stringify(read()) === JSON.stringify(s)) return;
  globalThis.localStorage.setItem(KEY, JSON.stringify(s));
  tell();
}
/** Utopia is itself again. */
export function stopSolo() {
  globalThis.localStorage.removeItem(KEY);
  shell = false;
  tell();
}

export const shellOpen = () => shell;
/** The app's menu › Open Utopia: home and the rest show until you're back in the app. */
export const openShell = () => void ((shell = true), tell());
export const closeShell = () => void ((shell = false), tell());
/** Where the shell sends `path` (`one`: soloLive, or null when off or locked), else null. Only home moves, and not while the shell is open: links and every other screen work as usual. */
export const soloRoute = (path: string, one: string | null) => (one && path === "/" && !shell ? `/app/${one}` : null);

const hex = (h?: string) => (/^#[0-9a-f]{6}$/i.test(h ?? "") ? h! : /^#[0-9a-f]{3}$/i.test(h ?? "") ? `#${[...h!.slice(1)].map((x) => x + x).join("")}` : theme.color.accent);
/** The colour it wears (its own, else Utopia's accent) and the ink that reads on it. */
export const tint = (s: Pick<Solo, "color">) => {
  const bg = hex(s.color);
  const { white, black } = theme.color;
  return { bg, ink: contrast(bg, white) >= contrast(bg, black) ? white : black };
};

type ManifestIcon = { src: string; sizes: string; type: string; purpose: string };
/** The install manifest for Utopia shown as `s`: its name, colour, icons and page. Utopia's own id, so an installed Utopia becomes it rather than a second app (apps of their own come later). */
export const soloManifest = (s: Solo, root: string, icons: ManifestIcon[]) => ({
  name: s.name, short_name: s.name, id: root, start_url: `${root}app/${encodeURIComponent(s.app)}`, scope: root,
  display: "standalone", orientation: "portrait", background_color: theme.color.bg, theme_color: tint(s).bg, icons,
});

/** Its icon as a PNG data URL: the emoji on its colour, rounded or full-bleed (a phone masks those itself). Null without a 2D canvas. */
export function drawIcon(s: Solo, size: number, round = true) {
  const can = document.createElement("canvas");
  can.width = can.height = size;
  const g = can.getContext("2d");
  if (!g) return null;
  g.fillStyle = tint(s).bg;
  if (round && g.roundRect) {
    g.beginPath();
    g.roundRect(0, 0, size, size, size * 0.22);
    g.fill();
  } else g.fillRect(0, 0, size, size);
  g.font = `${Math.round(size * 0.5)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(textMark(s.icon) || [...s.name][0] || "U", size / 2, size * 0.54); // emoji sit a little high on their baseline
  return can.toDataURL("image/png");
}

// --- T12 · Child apps on the device's own launcher ---
// Apps the person chose to show on the system launcher as their own: each opens Utopia straight into that app, solo (reusing
// showAsOne), and shares the one library. Per device, like the solo switch: this list lives in this device's storage and never syncs.
const CHILDREN = "utopia:children";
const childList = (): string[] => {
  try {
    const a = JSON.parse(globalThis.localStorage.getItem(CHILDREN) ?? "[]");
    return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};
/** The app ids shown as children on this device (newest first). */
export const children = childList;
export const isChild = (id: string) => childList().includes(id);
/** Only the children still installed (an uninstalled one drops off the launcher list; its launcher icon just can't open any more). */
export const childLive = (has: (id: string) => unknown) => childList().filter((id) => has(id));
/** Mark (or unmark) an app as a child of its own on this device. */
export function setChild(id: string, on: boolean) {
  const have = childList(), next = on ? [...new Set([id, ...have])] : have.filter((x) => x !== id);
  if (JSON.stringify(next) === JSON.stringify(have)) return;
  if (next.length) globalThis.localStorage.setItem(CHILDREN, JSON.stringify(next));
  else globalThis.localStorage.removeItem(CHILDREN);
  tell();
}

/** The link a child app opens: straight into the app, solo (?solo=1). Native and the Mac app use the utopia:// scheme; it routes to /app/<id>. */
export const childLink = (id: string) => link(`app/${encodeURIComponent(id)}?solo=1`);
/** A child app's own PWA scope on the web: `/app/<id>/`, a path of its own so it installs beside Utopia rather than replacing it. */
export const childScope = (root: string, id: string) => `${root}app/${encodeURIComponent(id)}/`;
export const childStart = (root: string, id: string) => `${childScope(root, id)}?solo=1`;
/** Where the per-app manifest is served (the service worker answers it from the child cache; see public/sw.js). */
export const childManifestUrl = (root: string, id: string) => `${childScope(root, id)}manifest.webmanifest`;
/**
 * A child app's own install manifest: its name, colour, icons and a scope of its own, with an `id` of its own too, so the browser
 * installs it as a separate PWA beside Utopia (unlike soloManifest, which wears Utopia's own id to replace it).
 */
export const childManifest = (s: Solo, root: string, icons: ManifestIcon[]) => {
  const scope = childScope(root, s.app);
  return {
    name: s.name, short_name: s.name, id: scope, start_url: childStart(root, s.app), scope,
    display: "standalone", orientation: "portrait", background_color: theme.color.bg, theme_color: tint(s).bg, icons,
  };
};

/** The pinned-shortcut request for Android's ShortcutManager (the native module draws the icon from the app's emoji and colour). */
export const androidShortcut = (s: Solo) => ({ id: s.app, label: s.name, url: childLink(s.app) });
/** A tiny Mac app per child (scripts/mac-child.sh writes it to ~/Applications): its name, a bundle id of its own, and the link it opens. */
export const macChild = (s: Solo) => ({ name: s.name, bundleId: `${BRAND.macId.replace(/\.[^.]+$/, "")}.child.${slug(s.app)}`, url: childLink(s.app) });

/** A child-launch carries ?solo=1 on /app/<id>: whether to show Utopia as that app. */
export const wantsSolo = (v: unknown) => v === "1" || v === "true" || v === 1 || v === true;
/** Opening a child link shows Utopia as that app (reusing the solo switch), so it fills the screen like any solo app. No-op if it isn't installed. */
export function openChild(pkg: UtopiaPackage | null | undefined) { if (pkg) showAsOne(pkg); }

let was: { title: string; favicon?: string } | null = null; // Utopia's own, to put back
let made: { key: string; head: Record<string, string> } | null = null; // icons drawn once per look
/**
 * Web: the page wears `s` (null: Utopia's own again): title, favicon, Home Screen icon and name, and the install manifest as a data: URL
 * (headless Chromium reads it; the page's CSP allows manifest-src data:). `bar`: the browser bar takes its colour (on its screen, where the top bar has it too).
 */
export function wear(s: Solo | null, bar = false) {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  const el = <T extends HTMLElement>(q: string) => document.head.querySelector<T>(q);
  el<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute("content", s && bar ? tint(s).bg : theme.color.bg);
  if (!s && !was) return;
  was ??= { title: document.title, favicon: el<HTMLLinkElement>('link[rel~="icon"]')?.getAttribute("href") ?? undefined };
  const base = process.env.EXPO_BASE_URL ?? "", key = JSON.stringify(s);
  if (s && made?.key !== key) {
    const png = (size: number, round?: boolean) => drawIcon(s, size, round) ?? "";
    const icons = [{ src: png(192), sizes: "192x192", type: "image/png", purpose: "any" }, { src: png(512), sizes: "512x512", type: "image/png", purpose: "any" }, { src: png(512, false), sizes: "512x512", type: "image/png", purpose: "maskable" }];
    const m = soloManifest(s, `${location.origin}${base}/`, icons.filter((i) => i.src));
    made = { key, head: { manifest: `data:application/manifest+json,${encodeURIComponent(JSON.stringify(m))}`, touch: png(180, false), favicon: png(64) } };
  }
  const h = s && made ? made.head : null;
  document.title = s ? s.name : was.title;
  el('meta[name="apple-mobile-web-app-title"]')?.setAttribute("content", s ? s.name : "Utopia");
  el('link[rel="manifest"]')?.setAttribute("href", h?.manifest || `${base}/manifest.webmanifest`);
  el('link[rel="apple-touch-icon"]')?.setAttribute("href", h?.touch || `${base}/icon-180.png`);
  const fav = el<HTMLLinkElement>('link[rel~="icon"]') ?? (h?.favicon ? document.head.appendChild(Object.assign(document.createElement("link"), { rel: "icon" })) : null);
  if (h?.favicon) fav?.setAttribute("href", h.favicon);
  else if (was.favicon) fav?.setAttribute("href", was.favicon);
  else fav?.remove(); // one we added
}
