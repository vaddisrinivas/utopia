// app-hotkeys: an app names keys for its own actions in `utopia.keys` ({"mod+e": "add", "/": {"action": "search", "label": "Find"}}). The key names are UI Events' KeyboardEvent.key;
// `mod` is Command on a Mac and iPad, Control elsewhere. The shell's own keys (shell/keys.web.ts: ⌘K, ⌘, ⌘1 to ⌘9, Esc) and the browser's are never an app's; `?` opens the list.
type KeyDef = string | { action: string; label?: string };
export type Combo = { mod: boolean; ctrl: boolean; alt: boolean; shift: boolean; key: string };
type Ev = { key: string; code?: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean };

const NAMED: Record<string, string> = { enter: "Enter", return: "Enter", esc: "Escape", escape: "Escape", space: " ", tab: "Tab", backspace: "Backspace", delete: "Delete", del: "Delete", home: "Home", end: "End", pageup: "PageUp", pagedown: "PageDown", up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", arrowup: "ArrowUp", arrowdown: "ArrowDown", arrowleft: "ArrowLeft", arrowright: "ArrowRight" };
const SHOWN: Record<string, string> = { " ": "Space", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Escape: "Esc" };
const letter = (k: string) => /^[\p{L}\p{N}]$/u.test(k);

/** "mod+shift+n" → its parts; null when it is not a combination (an unknown modifier, no key, two keys). */
export function parseCombo(text: string): Combo | null {
  const parts = text === "+" ? ["+"] : text.endsWith("++") ? [...text.slice(0, -2).split("+"), "+"] : text.split("+"), key = parts.pop() ?? "", c: Combo = { mod: false, ctrl: false, alt: false, shift: false, key: "" };
  for (const m of parts.map((p) => p.trim().toLowerCase())) { if (m === "mod" || m === "ctrl" || m === "alt" || m === "shift") c[m] = true; else return null; }
  const k = key.trim() === "" && key.length ? " " : key.trim(), named = NAMED[k.toLowerCase()], f = /^f([1-9]|1[0-2])$/i.test(k) ? k.toUpperCase() : undefined;
  c.key = named ?? f ?? (k.length === 1 ? (letter(k) ? k.toLowerCase() : k) : "");
  return c.key ? c : null;
}
/** One spelling of a combination, for comparing and listing. */
export const canon = (c: Combo): string => [c.mod && "mod", c.ctrl && "ctrl", c.alt && "alt", c.shift && "shift", c.key].filter(Boolean).join("+");

/** Keys that are never an app's: the shell's, the browser's that a page cannot take anyway, and `?` (the list of an app's keys). */
const BASE = ["mod+k", "mod+,", ...Array.from({ length: 9 }, (_, i) => `mod+${i + 1}`), "mod+q", "mod+w", "mod+t", "mod+n", "mod+shift+n", "mod+shift+t", "mod+r", "mod+l", "mod+Tab"];
const RESERVED: ReadonlySet<string> = new Set([...BASE, ...BASE.map((k) => k.replace("mod+", "ctrl+")), "Escape", "?", "F5", "F11", "F12", "alt+ArrowLeft", "alt+ArrowRight"]); // ctrl+ too: it is mod on Windows and Linux

/** What `utopia.keys` gets wrong: a combination that is not one, an action the app does not have, a key the shell or the browser keeps, two entries for the same key. */
export function keysProblems(keys: unknown, actions: Record<string, unknown> | undefined): string[] {
  if (keys === undefined) return [];
  if (!keys || typeof keys !== "object" || Array.isArray(keys)) return ["keys: an object of key → action"];
  const out: string[] = [], seen = new Map<string, string>();
  for (const [text, def] of Object.entries(keys)) {
    const action = typeof def === "string" ? def : def && typeof def === "object" ? (def as { action?: unknown }).action : undefined, c = parseCombo(text), name = c && canon(c);
    if (!c || !name) out.push(`keys: "${text}" is not a key (like "mod+e", "/", "Enter", "shift+ArrowDown")`);
    else if (RESERVED.has(name)) out.push(`keys: "${text}" belongs to the shell or the browser; pick another`);
    else if (seen.has(name)) out.push(`keys: "${text}" and "${seen.get(name)}" are the same key`);
    else seen.set(name, text);
    if (typeof action !== "string" || !action) out.push(`keys: "${text}" needs an action name`);
    else if (!actions || !Object.hasOwn(actions, action)) out.push(`keys: "${text}" runs "${action}", which the app does not have`);
  }
  return out;
}

export type Binding = { combo: Combo; shown: string; action: string; label: string };
/** "new_item" → "New item": what a key's action is called when the app gives no label. */
const plain = (a: string) => { const t = a.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim().toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
/** How a combination is written on this keyboard: ⌘⇧N on a Mac, Ctrl+Shift+N elsewhere. */
export function show(c: Combo, mac: boolean): string {
  const key = SHOWN[c.key] ?? (c.key.length === 1 ? c.key.toUpperCase() : c.key);
  return mac ? `${c.ctrl ? "⌃" : ""}${c.alt ? "⌥" : ""}${c.shift ? "⇧" : ""}${c.mod ? "⌘" : ""}${key}` : [c.mod || c.ctrl ? "Ctrl" : "", c.alt ? "Alt" : "", c.shift ? "Shift" : "", key].filter(Boolean).join("+");
}
/** The app's usable keys, in the order written; entries that are not valid are left out (keysProblems says why). */
export function bindings(keys: unknown, mac: boolean): Binding[] {
  if (!keys || typeof keys !== "object" || Array.isArray(keys)) return [];
  return Object.entries(keys as Record<string, KeyDef>).flatMap(([text, def]) => {
    const c = parseCombo(text), action = typeof def === "string" ? def : def?.action, label = typeof def === "object" && def?.label ? def.label : typeof action === "string" ? plain(action) : "";
    return c && !RESERVED.has(canon(c)) && typeof action === "string" && action ? [{ combo: c, shown: show(c, mac), action, label }] : [];
  });
}
/** The key pressed. Option turns a Mac's letters into symbols: there the key itself counts. */
const keyOf = (e: Ev, mac: boolean) => { const k = (mac && e.altKey && /^(?:Key|Digit)(.)$/.exec(e.code ?? "")?.[1]) || e.key; return k.length === 1 && letter(k) ? k.toLowerCase() : k; };
/** Whether a keydown is this combination. A symbol that needs Shift to type (`?`) ignores the Shift state; a letter does not. */
export function matches(e: Ev, c: Combo, mac: boolean): boolean {
  const k = keyOf(e, mac);
  if (k !== c.key) return false;
  const ctrl = mac ? c.ctrl : c.mod || c.ctrl, meta = mac && c.mod; // `mod` is Command on a Mac, Control elsewhere
  if (e.ctrlKey !== ctrl || e.metaKey !== meta || e.altKey !== c.alt) return false;
  return c.key.length === 1 && !letter(c.key) ? true : c.shift === e.shiftKey;
}
