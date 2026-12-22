// The always-on ledger: what the runner did while no device was awake, kept in the runner's own store (the data file that syncs like a device).
// One record per pass (or per webhook-fired run), keyed by its time (and rule), so a retry or restart never lists a pass twice. Newest last, capped.
// `source: "agent"` is one run of an Agents Studio agent (agents.ts); `text` is what it did or why it was refused.
import { tryParse } from "@utopia/util/json";
export type RunRecord = { key: string; at: number; source: "pass" | "webhook" | "agent"; ok: boolean; error?: string; /** the rule a webhook fired */ flow?: string; agent?: string; text?: string };
export type Ledger = { add: (r: Omit<RunRecord, "key" | "source"> & { source?: RunRecord["source"] }) => RunRecord; list: () => RunRecord[] };

const KEY = "utopia:runner:runs", KEEP = 200;

export function makeLedger(store: Pick<Storage, "getItem" | "setItem">): Ledger {
  const list = (): RunRecord[] => { return tryParse(store.getItem(KEY), []); };
  const add: Ledger["add"] = (r) => {
    const source = r.source ?? "pass", rec: RunRecord = { ...r, source, key: `${source}-${r.at}${r.flow ? `-${r.flow}` : ""}${r.agent ? `-${r.agent}` : ""}` }, all = list();
    if (!all.some((x) => x.key === rec.key)) store.setItem(KEY, JSON.stringify([...all, rec].slice(-KEEP)));
    return rec;
  };
  return { add, list };
}
