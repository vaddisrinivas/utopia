// Workspaces on this device (ADR 0062): which one is open, the list, and which apps belong to which. Personal is the default and has no record:
// it holds every app no other workspace claims, so everything that exists today is in it and nothing moves or is lost. Other workspaces are
// records in perms.ts (they travel in the sync snapshot, ADR 0069); the one open is per device.
import { newId } from "@utopia/util/id";
import { workspaces, type Workspace } from "@utopia/runtime/perms";
import { dropRules } from "@utopia/net/manage";
import { isOn } from "@utopia/util/switches";
import { kept } from "@utopia/net/rules";
import { UserError } from "@utopia/util/say";

export const PERSONAL = "personal";
const CUR = "utopia:wsCurrent", ls = () => globalThis.localStorage;
const read = (): string => ls().getItem(CUR) ?? PERSONAL;

/** The workspace open now (Personal when the one saved is gone, e.g. left). */
export const current = (): string => { const id = read(); return id !== PERSONAL && workspaces.get(id) ? id : PERSONAL; };
/** A workspace's name (Personal's is given by the caller, in the person's language). */
export const nameOf = (id: string, personal: string) => (id === PERSONAL ? personal : workspaces.get(id)?.name?.trim() || personal);
/** Every workspace but Personal, as this device holds them, oldest first. */
export const others = (): Workspace[] => Object.values(workspaces.all());
export const known = (id: string) => id === PERSONAL || !!workspaces.get(id);

/** Open a workspace; an unknown id is refused. */
export function open(id: string) {
  if (!known(id)) throw new Error("No such workspace");
  ls().setItem(CUR, id);
}
/** A name no other workspace (or Personal) has: a taken one gets " 2", " 3"… */
export const unique = (n: string, self = ""): string => {
  if (!n) return n;
  const taken = new Set(others().filter((x) => x.id !== self).map((x) => x.name?.trim().toLowerCase()));
  taken.add("personal");
  let k = n, i = 1;
  while (taken.has(k.toLowerCase())) k = `${n} ${++i}`;
  return k;
};
/** Make a workspace (named, owned by this device's person) and open it. Returns its id. */
export function create(name: string): string {
  const n = unique(name.trim());
  if (!n) throw new UserError("Give the workspace a name");
  const id = newId();
  workspaces.set({ id, owner: ls().getItem("utopia:deviceId") ?? "me", groups: {}, people: {}, devices: {}, name: n, apps: [] });
  open(id);
  return id;
}
export function rename(id: string, name: string) {
  const ws = workspaces.get(id), n = unique(name.trim(), id);
  if (!ws) throw new Error("Personal keeps its name");
  if (!n) throw new UserError("Give the workspace a name");
  workspaces.set({ ...ws, name: n });
}
/** Whether somebody else manages this device for the workspace, also while its person goes on without them. */
export const managed = (id: string) => isOn("managed") && kept(id) !== undefined;
/** Whether what is taken out of the workspace is erased here too. */
export const erases = (id: string) => managed(id) && isOn("erase");
/** Leave: forget the workspace here; its apps are Personal's again (their data was never moved). Opens Personal when it was the open one. A managed one is left in Settings › Devices, where its data goes. */
export function leave(id: string) {
  if (!workspaces.get(id)) throw new Error("Personal can't be left");
  if (managed(id)) throw new UserError("This workspace manages this device: leave it in Settings › Devices");
  dropRules(id); // only while managing is switched off: nothing of it may count later
  workspaces.drop(id);
  if (read() === id) ls().setItem(CUR, PERSONAL);
}
/** Put an app in a workspace, or take it out (back to Personal). An app lives in one workspace; claiming it elsewhere moves it. */
export function assign(id: string, app: string, on: boolean) {
  const ws = workspaces.get(id);
  if (!ws) throw new Error("Personal holds what no other workspace does");
  for (const o of others()) if (o.id !== id && o.apps?.includes(app) && on) workspaces.set({ ...o, apps: o.apps.filter((a) => a !== app) });
  workspaces.set({ ...ws, apps: on ? [...new Set([...(ws.apps ?? []), app])] : (ws.apps ?? []).filter((a) => a !== app) });
}
/** Is the app in this workspace (default: the open one)? */
export const holds = (app: string, id = current()) => (id === PERSONAL ? !others().some((w) => w.apps?.includes(app)) : !!workspaces.get(id)?.apps?.includes(app));
/** The items whose app (by `id` of `x.utopia.id`) belongs to the open workspace: Home's apps, folders and widgets. */
export const scoped = <T extends { utopia: { id: string } }>(list: T[]): T[] => { const id = current(); return list.filter((a) => holds(a.utopia.id, id)); };
