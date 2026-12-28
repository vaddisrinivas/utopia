// The sync fallback ladder: the places a sync can go, in the order you set (a setting, not code). net/race.ts tries them. Only the way
// there changes: every route runs the same encrypted three-way merge (sync.ts).
export const ROUTES = ["nearby", "peers", "relay", "nostr", "folder"] as const;
export type Route = (typeof ROUTES)[number];
/** An order as typed or stored ("nearby, relay"; a list) → known routes, once each, in that order; nothing usable → the default. */
export const routeList = (v: unknown): Route[] => {
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[\s,>→]+/) : [];
  const out = [...new Set(raw.map((x) => String(x).trim().toLowerCase()).filter((x): x is Route => (ROUTES as readonly string[]).includes(x)))];
  return out.length ? out : ROUTES.filter((r) => r !== "nostr"); // the public relays are a choice, never a default
};
