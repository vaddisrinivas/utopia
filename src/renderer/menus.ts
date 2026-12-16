// Menus an app declares (ADR 0070, R4): the same `utopia.keys` that bind shortcuts are the app's menu (label, shortcut, action), so the desktop shells show them in the menu bar and a
// right-click shows them in the page. One declaration, three surfaces; nothing new for the author to write.
import { bindings } from "../../packages/blocks/hotkeys";
import type { AppRuntime } from "../../packages/runtime/runtime";

export type MenuItem = { label: string; shortcut: string; action: string };
export const menuFor = (keys: unknown, mac: boolean): MenuItem[] => bindings(keys as never, mac).map((b) => ({ label: b.label, shortcut: b.shown, action: b.action }));
/** Runs a menu item as the app's own action (the same call a shortcut makes). */
export const choose = (rt: Pick<AppRuntime, "call">, item: MenuItem) => rt.call(item.action).catch(() => undefined);
type Shell = { call?: (op: string, args?: object) => Promise<unknown> };
/** Tell the desktop shell (Mac or Tauri) the app's menu, when it has an op for it; returns what it was given. A shell without the op ignores it. */
export function publishMenu(app: string, items: MenuItem[], shell: Shell | undefined = (globalThis as unknown as Record<string, Shell | undefined>).utopiaMac ?? (globalThis as unknown as Record<string, Shell | undefined>).utopiaDesktop) {
  void shell?.call?.("menu", { app, items }).catch(() => undefined);
  return items;
}
