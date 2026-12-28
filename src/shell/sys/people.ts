// Who an app is shared with (shared capability `people`, ADR 0029, shared.ts): the route's app (`?id`), or on the Workspaces screen the open workspace (ADR 0167).
// Start sharing on a relay, show the link and QR, see who can change what, approve a join, remove someone, hand over, name a stand-in, leave or stop, sync now.
// What it says is in packages/device/sharePeople.ts. A failure throws its message, which is toasted.
import * as Clipboard from "expo-clipboard";
import { toast } from "@utopia/core/ui";
import { library } from "@utopia/device/device";
import { door } from "@utopia/device/shareDoor";
import { anewFirst, answered, called, confirmFirst, dropQuestion, leaveFirst, linkOf, peopleState, person, rekeying, target as id, wait } from "@utopia/device/sharePeople";
import { UserError } from "@utopia/util/say";
import { ops, provide } from "../capabilities";
import { w } from "../strings/localize";
import { tell } from "@utopia/util/changes";
import { nameForOthers } from "@utopia/runtime/descriptor";

provide("people", "The share of the route's app, or of the open workspace: a list of 0 or 1 `alone` (not shared), `within` (shared with its workspace) or `shared` with its role line, link, invitation, who asks to join, who is in, hand-over and stand-in; `confirm`: the question waiting for a yes", peopleState, { reset: dropQuestion });
const done = (said: string) => (tell(), toast(said));
const heir = (at: string) => { const c = library.shareOf(at); return !!c && !!library.sharedBase(at).members?.[c.me]?.heir; };
const removeNow = async (at: string, m: string) => { rekeying.add(at); try { await library.removeMember(at, [m]); } finally { rekeying.delete(at); } done(w("Removed. The others move to a new code on their own")); };
ops("people", {
  start: ["Start sharing the route's app on a relay", "relay?:string name?:string", async (a, p) => { await library.share(id(p), String(a.relay), String(a.name ?? "") || nameForOthers()); done(w("{name} is shared", { name: called(id(p)) })); }],
  sync: ["Sync the shared app now", "", async (_a, p) => { await library.syncShared(id(p)); done(w("Synced")); }],
  copy: ["Copy the share link: only send it to people you share with", "", async (_a, p) => { const at = id(p), link = linkOf(at); if (!link) throw new UserError(wait(library.shareOf(at)!.relay, at)); if ((await Clipboard.setStringAsync(link)) === false) throw new UserError(w("Couldn't copy the link")); toast(w("Link copied: only send it to people you share with")); }],
  admit: ["Let a device in, or change its role (editor or viewer)", "m:string role:string", async (a, p) => { await library.admit(id(p), String(a.m), a.role === "viewer" ? "viewer" : "editor"); done(w("Role changed")); }],
  remove: ["Remove a device; the others move to a new code on their own", "m:string", (a, p) => removeNow(id(p), String(a.m))],
  askRemove: ["Remove a device, after a yes that says what they keep", "m:string", (a, p) => { const at = id(p), m = String(a.m); confirmFirst([w("{who} keeps what they already have. They get nothing new, and can't change yours.", { who: person(at, m) })], w("Remove"), () => removeNow(at, m)); }],
  leave: ["Stop sharing, or leave a share; its data stays here", "", (_a, p) => { const at = id(p), name = called(at); return leaveFirst(at, async () => { await library.leave(at); done(w("{name} isn't shared now; its data stays here", { name })); }); }],
  invite: ["Make an invitation: a link that lets someone ask to join, for a day", "", async (_a, p) => { await door.invite(id(p)); tell(); }],
  uninvite: ["Cancel the invitation: nobody can ask with it any more", "", async (_a, p) => { await door.uninvite(id(p)); done(w("Invitation cancelled")); }],
  offer: ["Offer the share to a member, after a yes: they become the owner once they accept", "m:string", (a, p) => { const at = id(p), m = String(a.m); confirmFirst([w("{who} will decide who gets in, and you stay as an editor. It happens when they accept, within 7 days.", { who: person(at, m) })], w("Make owner"), async () => { await door.offer(at, m); done(w("Offer sent")); }); }],
  unoffer: ["Take the offer to hand over back", "", async (_a, p) => { await door.offer(id(p), null); tell(); }],
  answer: ["Accept or decline becoming the owner", "yes:boolean", async (a, p) => { await door.answer(id(p), a.yes === true); done(a.yes === true ? w("You become the owner when their device has seen your answer") : w("You said no. Nothing changes")); }],
  standIn: ["Name the member who may take over if the owner's devices are lost; empty for nobody", "m:string", async (a, p) => { await door.standIn(id(p), String(a.m) || null); tell(); }],
  takeOver: ["The stand-in asks to take over, after a yes", "", (_a, p) => { const at = id(p), own = heir(at); confirmFirst([own ? w("This device becomes the owner at once. The others follow by themselves. The device that owned it is out.") : w("Everyone is told. The owner can refuse for 30 days, and everything goes on as before meanwhile.")], own ? w("Take over") : w("Ask to take over"), async () => { await door.takeOver(at); done(own ? w("You are the owner now") : w("Everyone has been told")); }); }],
  refuse: ["The owner says no to a take-over", "", async (_a, p) => { await door.refuse(id(p)); done(w("Refused. You stay the owner")); }],
  follow: ["Go with the new owner, or stay with the old one", "yes:boolean", async (a, p) => { await door.follow(id(p), a.yes === true); tell(); }],
  anew: ["Share this device's copy anew as its owner, after a yes", "", (_a, p) => anewFirst(id(p))],
  yes: ["Yes to the question on the screen", "", answered],
  no: ["No to the question on the screen", "", () => { dropQuestion(); tell(); }],
});
