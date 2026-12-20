// Who an app is shared with (shared capability `people`, ADR 0029, shared.ts): the route's app (`?id`). Start sharing on a relay, show the link and QR, see who can change what,
// approve a join, remove someone, leave or stop, sync now. A failure throws its message, which is toasted.
import * as Clipboard from "expo-clipboard";
import { toast } from "../../renderer/ui";
import { library } from "../../../packages/device/device";
import { can, type Role } from "../../../packages/sync/session";
import { shareText } from "../../../packages/sync/shared";
import { fingerprint, keyOf } from "../../../packages/sync/sign";
import { ops, provide } from "../capabilities";
import { nm, w } from "../strings/localize";
import { tell } from "../undo";

const may = (r: Role) => (can(r, "manage") ? w("owner: changes it and decides who's in") : can(r, "write") ? w("editor: can change it") : w("viewer: can only see it"));

provide("people", "The route's app share state: a list of 0 or 1 `alone` (not shared) or `shared` with its role line, link, who asks to join and who is in", (p = {}) => {
  const id = p.id ?? "", c = library.shareOf(id), base = library.sharedBase(id), owner = c?.role === "owner", added = !!c && (owner || !!base.members?.[c.me]);
  if (!c) return { alone: [{}], shared: [] };
  return {
    alone: [],
    shared: [{
      owner, link: shareText(c), stop: owner ? w("Stop sharing") : w("Leave"),
      role: owner ? w("You own this share. Anyone with the link sees its data; only editors you add can change it.") : added ? w("Your role: {p1}.", { p1: may(c.role) }) : w("Waiting for the owner to add this device ({p1}). Until then you can only see it.", { p1: fingerprint(keyOf(c.key)) }),
      asks: Object.entries(owner ? library.shareAsks(id) : {}).map(([m, a]) => ({ m, title: `${a.name ? `${a.name} · ` : ""}${w("Device {code} asks to join", { code: fingerprint(a.key) })}` })),
      members: Object.entries(base.members ?? {}).map(([m, { role, key, name }]) => ({
        m, title: m === c.me ? w("This device") : `${name ? `${name} · ` : ""}Device ${fingerprint(key)}`, sub: may(role),
        manage: owner && m !== c.me ? [{ m, to: role === "editor" ? "viewer" : "editor", label: role === "editor" ? w("Make viewer") : w("Make editor") }] : [],
      })),
    }],
  };
});
const id = (p?: Record<string, string>) => p?.id ?? "";
const done = (said: string) => (tell(), toast(said));
ops("people", {
  start: ["Start sharing the route's app on a relay", "relay?:string name?:string", async (a, p) => { await library.share(id(p), String(a.relay), String(a.name ?? "")); done(w("{name} is shared", { name: nm(library.get(id(p))) })); }],
  sync: ["Sync the shared app now", "", async (_a, p) => { await library.syncShared(id(p)); done(w("Synced")); }],
  copy: ["Copy the share link: only send it to people you share with", "", async (_a, p) => { await Clipboard.setStringAsync(shareText(library.shareOf(id(p))!)); toast(w("Link copied: only send it to people you share with")); }],
  admit: ["Let a device in, or change its role (editor or viewer)", "m:string role:string", async (a, p) => { await library.admit(id(p), String(a.m), a.role === "viewer" ? "viewer" : "editor"); done(w("Role changed")); }],
  remove: ["Remove a device; the others move to a new code on their own", "m:string", async (a, p) => { await library.removeMember(id(p), [String(a.m)]); done(w("Removed. The others move to a new code on their own")); }],
  leave: ["Stop sharing, or leave a share; its data stays here", "", async (_a, p) => { await library.leave(id(p)); done(w("{name} isn't shared now; its data stays here", { name: nm(library.get(id(p))) })); }],
});
