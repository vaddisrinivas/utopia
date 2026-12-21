// A recipient asks for a change to a shared record without editing it (K18). The creator reviews; nothing is lost either way:
// the request keeps what was asked and the record as the asker saw it, and accepting never overwrites a newer edit silently.
import { z } from "zod";
import { UserError } from "@utopia/util/say";

export const Request = z.object({
  id: z.string(), app: z.string(), record: z.string(), from: z.string(), at: z.number(),
  /** Fields the asker wants set (null deletes a field). */
  change: z.record(z.string(), z.unknown()),
  /** The record as the asker saw it; used to tell whether it moved since. */
  base: z.record(z.string(), z.unknown()),
  note: z.string().optional(),
  status: z.enum(["open", "accepted", "declined", "conflict"]),
});
export type Request = z.infer<typeof Request>;
export type Rec = Record<string, unknown>;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A new open request; `change` is trimmed to fields that differ from `base`. */
export function ask(r: { id: string; app: string; record: string; from: string; at: number; base: Rec; change: Rec; note?: string }): Request {
  const change = Object.fromEntries(Object.entries(r.change).filter(([k, v]) => !same(v, r.base[k])));
  if (!Object.keys(change).length) throw new UserError("Nothing to change");
  return Request.parse({ ...r, change, status: "open" });
}

/** Creator accepts against the current record. Fields edited since the asker looked are not overwritten: the request becomes `conflict` and lists them. */
export function accept(req: Request, current: Rec): { request: Request; record: Rec; clashes: string[] } {
  const clashes = Object.keys(req.change).filter((k) => !same(current[k], req.base[k]) && !same(current[k], req.change[k]));
  if (clashes.length) return { request: { ...req, status: "conflict" }, record: current, clashes };
  const record = { ...current };
  for (const [k, v] of Object.entries(req.change)) if (v === null) delete record[k]; else record[k] = v;
  return { request: { ...req, status: "accepted" }, record, clashes };
}

export const decline = (req: Request): Request => ({ ...req, status: "declined" });

// ---- storage: the creator's list of requests, kept on this device (nothing is deleted: decided ones stay, newest last)
const KEY = "utopia:requests";
export type Requests = { list: () => Request[]; add: (r: Request) => Request; decide: (id: string, accepted: boolean, current: Rec) => { request: Request; record: Rec; clashes: string[] } };
export function makeRequests(store: Pick<Storage, "getItem" | "setItem">): Requests {
  const list = (): Request[] => { try { return JSON.parse(store.getItem(KEY) ?? "[]"); } catch { return []; } };
  const put = (all: Request[]) => store.setItem(KEY, JSON.stringify(all));
  const add = (r: Request) => { const all = list(); if (!all.some((x) => x.id === r.id)) put([...all, r]); return r; }; // idempotent by id: a retried delivery lists once
  const decide: Requests["decide"] = (id, ok, current) => {
    const all = list(), req = all.find((x) => x.id === id);
    if (!req || (req.status !== "open" && req.status !== "conflict")) throw new UserError("No open request");
    const out = ok ? accept(req, current) : { request: decline(req), record: current, clashes: [] as string[] };
    put(all.map((x) => (x.id === id ? out.request : x)));
    return out;
  };
  return { list, add, decide };
}
