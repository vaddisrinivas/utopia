import { CONTRACTS } from "@utopia/runtime/contracts.gen";
import { build, events } from "@utopia/net/log";

export { events };

/** What "Copy diagnostics" puts on the clipboard: events, app ids and versions, the build. No data, keys, codes, passwords or URLs. */
export function diagnostics(apps: { id: string; rev?: string }[], now = Date.now()) {
  const t = (n: number) => new Date(n).toISOString();
  return [
    `Utopia ${build()} · ${t(now)}`,
    "Contracts:", ...CONTRACTS.map(([id, v]) => `  ${id} ${v}`),
    "Apps:", ...apps.map((a) => `  ${a.id} ${a.rev ?? "no rev"}`),
    "Events:", ...events().map((e) => `  ${t(e.at)} ${e.app || "-"} ${e.kind} ${e.msg}`),
  ].join("\n");
}

/** "Save diagnostics": a JSON file the person shares by hand. Built field by field from an allow-list (never by spreading an object): ids, versions, counts, sizes and the already value-free event lines. No content, keys, codes or URLs. */
export function bundle(o: { apps: { id: string; rev?: string }[]; device: string; storage?: { used: number | null; quota: number | null }; now?: number }) {
  const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : null);
  return {
    format: 1,
    build: build(),
    at: new Date(o.now ?? Date.now()).toISOString(),
    device: String(o.device).slice(0, 24),
    contracts: Object.fromEntries(CONTRACTS.map(([id, v]) => [id, v])),
    apps: o.apps.map((a) => ({ id: a.id, rev: a.rev ?? null })),
    storage: { used: num(o.storage?.used), quota: num(o.storage?.quota) },
    events: events().slice(0, 50).map((e) => ({ at: new Date(e.at).toISOString(), app: e.app || null, kind: e.kind, msg: e.msg })),
  };
}
