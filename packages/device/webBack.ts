import type { JsonObject } from "@utopia/a2ui";
import { lockedOpen } from "./resume";
/** On the web an app's screens live inside one route, so the browser's Back would leave the app from any of them. Each screen past the first
 *  gets its own history entry: a copy of the route's entry (the router sees the same place) with the depth added. */
type Win = {
  history: { readonly state: unknown; pushState(state: unknown, unused: string): void; go(delta: number): void };
  addEventListener(type: "popstate", f: () => void): void;
  removeEventListener(type: "popstate", f: () => void): void;
};
type Screens = { pkg?: { utopia: { id: string } }; stack: string[]; data: JsonObject; processor: { subscribe(f: () => void): unknown }; run(ops: ({ go: string } | { back: true })[], event: Record<string, never>): Promise<unknown> };

/** The router rewrites an entry's state while the page stays where it is (on a reload too): the depth goes with it. */
export function keepDepth(win: { history: { readonly state: unknown; replaceState(state: unknown, unused: string, url?: string | URL | null): void }; location: { href: string; pathname: string } }) {
  const replace = win.history.replaceState.bind(win.history);
  win.history.replaceState = (state, unused, url) => {
    const screen = (win.history.state as { screen?: number } | null)?.screen;
    replace(screen && (!url || new URL(url, win.location.href).pathname === win.location.pathname) ? { ...(state as object), screen } : state, unused, url);
  };
}
if (typeof window !== "undefined" && typeof window.history?.replaceState === "function") keepDepth(window); // on import: before the router's first rewrite

export function followScreens(win: Win, rt: Screens, focused: () => boolean) {
  const depth = () => (win.history.state as { screen?: number } | null)?.screen ?? 0;
  const seen: string[] = []; // the screen at each depth, for Forward
  let going: (() => void) | null = null; // a go() we asked for hasn't answered yet
  const back = (n: number, then: () => void = () => undefined) => { going = then; win.history.go(-n); };
  const sync = () => {
    if (going || !focused()) return;
    const want = rt.stack.length - 1, at = depth();
    rt.stack.forEach((s, i) => (seen[i] = s));
    if (at > want) return back(at - want);
    for (let d = at + 1; d <= want; d++) win.history.pushState({ ...(win.history.state as object), screen: d }, "");
  };
  const popped = () => {
    const then = going;
    if (then) { going = null; then(); return; }
    if (!focused()) return;
    const at = depth(), now = rt.stack.length - 1;
    if (at < now) void rt.run(Array.from({ length: now - at }, () => ({ back: true as const })), {});
    else if (at > now && lockedOpen(rt.data, rt.pkg?.utopia.id ?? "")) sync(); // Forward to a locked note: not without its Unlock
    else if (at > now && seen[at]) void rt.run(seen.slice(now + 1, at + 1).map((go) => ({ go })), {});
  };
  win.addEventListener("popstate", popped);
  const off = rt.processor.subscribe(sync);
  sync();
  return {
    sync,
    /** Before the app's route is removed: true when entries of its own had to go first; `then` carries on. */
    leave(then: () => void) {
      const n = depth();
      if (!n || !focused()) return false;
      back(n, then);
      return true;
    },
    stop() {
      win.removeEventListener("popstate", popped);
      if (typeof off === "function") off();
      else (off as { unsubscribe?: () => void } | undefined)?.unsubscribe?.();
    },
  };
}
