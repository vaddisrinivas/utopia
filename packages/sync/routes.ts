// The sync fallback ladder: the places a sync can go, in the order you set (a setting, not code). The first that works ends the round;
// one that is not set up is skipped, one that fails is logged and the next is tried. Only the way there changes: every route runs the
// same encrypted three-way merge (sync.ts). Pure, so tests drive it with fakes.
import { has } from "@utopia/net/build";
export const ROUTES = ["nearby", "peers", "relay", "nostr", "folder"] as const;
export type Route = (typeof ROUTES)[number];
/** What each route means, for the setting's help text. */
export const ROUTE_ABOUT: Record<Route, string> = {
  nearby: "your devices on the same Wi-Fi", peers: "a device's last known address (LAN or Tailscale)", relay: "your relay or Google account", nostr: "the public Nostr relays (end-to-end sealed)", folder: "your folder or storage",
};
/** An order as typed or stored ("nearby, relay"; a list) → known routes, once each, in that order; nothing usable → the default. */
export const routeList = (v: unknown): Route[] => {
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[\s,>→]+/) : [];
  const out = [...new Set(raw.map((x) => String(x).trim().toLowerCase()).filter((x): x is Route => (ROUTES as readonly string[]).includes(x)))];
  return out.length ? out : ROUTES.filter((r) => r !== "nostr"); // the public relays are a choice, never a default
};
/**
 * Tries each route in order. `run[route]` gives undefined when the route isn't set up here (skipped), else whether a round happened
 * (false: nothing to reach, e.g. no device nearby: next). A throw goes to `fail` and the next is tried. Resolves with the route that worked,
 * or the first error when every route that was tried failed.
 */
export async function climb(order: Route[], run: Partial<Record<Route, () => Promise<boolean> | undefined>>, fail: (r: Route, e: unknown) => void = () => undefined): Promise<{ via?: Route; error?: unknown; tried: number }> {
  let error: unknown, tried = 0;
  for (const r of order.filter((x) => has("sync", x))) { // a build can leave transports out (build.ts)
    const go = run[r]?.();
    if (!go) continue;
    tried++;
    try {
      if (await go) return { via: r, tried };
    } catch (e) {
      error ??= e;
      fail(r, e);
    }
  }
  return { error, tried };
}
