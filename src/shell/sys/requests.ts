// Requests (K18): what people you share with asked you to change. Accept applies it unless the record moved since (then it stays a conflict you see); decline keeps the request.
import { accept, makeRequests, type Request } from "@utopia/sync/requests";
import { library } from "@utopia/device/device";
import { isShut } from "@utopia/runtime/shut";
import { ops, provide, system } from "../capabilities";
import { w } from "../strings/localize";
import { banner, lazyApp } from "./kit";
const app = lazyApp("requests");

const store = () => makeRequests(globalThis.localStorage);
const appName = (r: Request) => library.get(r.app)?.name ?? r.app;
const line = (r: Request) => isShut(r.app) ? w("{name} is closed on this device", { name: appName(r) }) : Object.entries(r.change).map(([k, v]) => `${k}: ${v === null ? w("(remove)") : String(v)}`).join(", ");
/** The row `record` in any list of the app's data (rows have an `id`). */
const find = (r: Request) => {
  const data = (library.data(r.app) ?? {}) as Record<string, unknown>;
  for (const [t, v] of Object.entries(data)) if (Array.isArray(v)) { const i = v.findIndex((x) => x?.id === r.record); if (i >= 0) return { t, row: v[i] as Record<string, unknown> }; }
};

/** Requests to this device's creator: ask arrives (stored once per id), listed open first, decided ones stay. */
export const addRequest = (r: Request) => store().add(r);
provide("requests", "Requests people made on what you shared: those open (with Accept and Decline) and those decided", () => {
  const all = store().list(), open = all.filter((r) => r.status === "open" || r.status === "conflict"), done = all.filter((r) => !open.includes(r)).slice(-10).reverse();
  return {
    empty: open.length ? [] : [{}],
    open: open.map((r) => ({ id: r.id, title: `${appName(r)} · ${r.record}`, sub: `${r.from}: ${line(r)}${r.status === "conflict" ? ` · ${w("changed since; look again")}` : ""}` })),
    anyDone: done.length ? [{}] : [],
    done: done.map((r) => ({ id: r.id, text: `${appName(r)} · ${r.record} · ${r.status === "accepted" ? w("accepted") : w("declined")}` })),
  };
});
const decide = (id: string, ok: boolean) => {
  const r = store().list().find((x) => x.id === id);
  if (!r) return banner(new Error(w("That request is gone")));
  if (ok && (isShut(r.app) || library.data(r.app)?.$locked)) return banner(new Error(w("Unlock {name} first", { name: appName(r) }))); // shut: its lists can't be seen
  const hit = find(r);
  if (ok && !hit) { store().decide(id, false, {}); return banner(new Error(w("The record is gone, so the request was declined and kept"))); }
  if (ok && hit) { // the record first: a request is marked accepted only once its change is stored
    const written = library.change(r.app, (now) => ({ [hit.t]: (now[hit.t] as Record<string, unknown>[]).map((x) => (x?.id === r.record ? accept(r, x).record : x)) }) as never);
    if (!written.ok) return banner(new Error(written.text));
  }
  const out = store().decide(id, ok, hit?.row ?? {});
  return out.clashes.length ? banner(new Error(w("Changed since they asked: {names}", { names: out.clashes.join(", ") }))) : [];
};
ops("requests", {
  accept: ["Apply a request to the record, unless it changed since (then the request stays open as a conflict)", "id:string", (a) => decide(String(a.id), true), "array"],
  decline: ["Decline a request; it stays in the list", "id:string", (a) => decide(String(a.id), false), "array"],
});
export const requests = system("requests", app);
