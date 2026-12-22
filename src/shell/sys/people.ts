// Who an app is shared with (shared capability `people`, ADR 0029, shared.ts): the route's app (`?id`). Start sharing on a relay, show the link and QR, see who can change what,
// approve a join, remove someone, leave or stop, sync now. A failure throws its message, which is toasted.
import * as Clipboard from "expo-clipboard";
import { toast } from "@utopia/core/ui";
import { library } from "@utopia/device/device";
import { can, type Role } from "@utopia/runtime/session/session";
import { shareLink } from "@utopia/runtime/session/shared";
import { fingerprint, keyOf } from "@utopia/spec/sign";
import { UserError } from "@utopia/util/say";
import { BRAND } from "@utopia/util/brand";
import { ops, provide } from "../capabilities";
import { nm, w } from "../strings/localize";
import { tell } from "@utopia/util/changes";

const id = (p?: Record<string, string>) => p?.id ?? "";
const rekeying = new Set<string>(); // apps whose code is being replaced after a removal: the old link is dead, the new one is not there yet
const wait = (relay: string, app: string) => (rekeying.has(app) ? w("Making a new code for the others: copy the link in a moment") : relay ? "" : w("This share has no relay yet, so it has no link: stop sharing and start again"));
const may = (r: Role) => (can(r, "manage") ? w("owner: changes it and decides who's in") : can(r, "write") ? w("editor: can change it") : w("viewer: can only see it"));

provide("people", "The route's app share state: a list of 0 or 1 `alone` (not shared) or `shared` with its role line, link, who asks to join and who is in", (p = {}) => {
  const id = p.id ?? "", c = library.shareOf(id), base = library.sharedBase(id), owner = c?.role === "owner", added = !!c && (owner || !!base.members?.[c.me]);
  if (!c) return { alone: [{}], shared: [] };
  return {
    alone: [],
    shared: [{
      owner, link: wait(c.relay, id) ? "" : shareLink(c, BRAND.domain), copy: wait(c.relay, id) ? [] : [{}], wait: wait(c.relay, id) ? [{ text: wait(c.relay, id) }] : [], stop: owner ? w("Stop sharing") : w("Leave"),
      role: owner ? w("You own this share. Anyone with the link sees its data; only editors you add can change it.") : added ? w("Your role: {p1}.", { p1: may(c.role) }) : w("Waiting for the owner to add this device ({p1}). Until then you can only see it.", { p1: fingerprint(keyOf(c.key)) }),
      asks: Object.entries(owner ? library.shareAsks(id) : {}).map(([m, a]) => ({ m, title: `${a.name ? `${a.name} · ` : ""}${w("Device {code} asks to join", { code: fingerprint(a.key) })}` })),
      members: Object.entries(base.members ?? {}).map(([m, { role, key, name }]) => ({
        m, title: m === c.me ? w("This device") : `${name ? `${name} · ` : ""}Device ${fingerprint(key)}`, sub: may(role),
        manage: owner && m !== c.me ? [{ m, to: role === "editor" ? "viewer" : "editor", label: role === "editor" ? w("Make viewer") : w("Make editor") }] : [],
      })),
    }],
  };
});
const done = (said: string) => (tell(), toast(said));
ops("people", {
  start: ["Start sharing the route's app on a relay", "relay?:string name?:string", async (a, p) => { await library.share(id(p), String(a.relay), String(a.name ?? "")); done(w("{name} is shared", { name: nm(library.get(id(p))) })); }],
  sync: ["Sync the shared app now", "", async (_a, p) => { await library.syncShared(id(p)); done(w("Synced")); }],
  copy: ["Copy the share link: only send it to people you share with", "", async (_a, p) => { const c = library.shareOf(id(p))!, no = wait(c.relay, id(p)); if (no) throw new UserError(no); await Clipboard.setStringAsync(shareLink(c, BRAND.domain)); toast(w("Link copied: only send it to people you share with")); }],
  admit: ["Let a device in, or change its role (editor or viewer)", "m:string role:string", async (a, p) => { await library.admit(id(p), String(a.m), a.role === "viewer" ? "viewer" : "editor"); done(w("Role changed")); }],
  remove: ["Remove a device; the others move to a new code on their own", "m:string", async (a, p) => { rekeying.add(id(p)); try { await library.removeMember(id(p), [String(a.m)]); } finally { rekeying.delete(id(p)); } done(w("Removed. The others move to a new code on their own")); }],
  leave: ["Stop sharing, or leave a share; its data stays here", "", async (_a, p) => { await library.leave(id(p)); done(w("{name} isn't shared now; its data stays here", { name: nm(library.get(id(p))) })); }],
});
