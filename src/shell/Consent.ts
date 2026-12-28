// What an app asks for, one line each, and who made it (ADR 0029): the words of the consent screen (sys/consent.ts), also read by the app's settings page.
import { askLines } from "@utopia/sync/channel";
import { library } from "@utopia/device/device";
import { linkProblems } from "@utopia/device/home";
import { scheduleText } from "@utopia/runner/schedule";
import { RESERVED, permsAsked, connectorAsks, scheduleOf, type UtopiaPackage, type extraAsks } from "@utopia/runtime/package";
import { fingerprint, sameAsOneOf } from "@utopia/spec/sign";
import { startersNow } from "@utopia/runtime/bundled";
import { why } from "@utopia/runtime/why";
import { notesLine } from "@utopia/ai/layers";
import { nm, w } from "./strings/localize";

type More = ReturnType<typeof extraAsks>;
const appName = (id: string) => nm(library.get(id), id.replace(/(^|-)([a-z])/g, (_, dash, c) => (dash ? " " : "") + c.toUpperCase()));
/** An app `pkg`'s file names that the person doesn't have (`food/meals`, `food.meals`). The screen never calls it theirs; the yes still covers it once added. */
const absent = (pkg: UtopiaPackage, t: string) => { const a = t.split(/[/.]/)[0]; return a !== pkg.utopia.id && !RESERVED.has(a) && !library.get(a); };
/** One sentence for reading and one for writing, naming them. */
const later = (pkg: UtopiaPackage, reads: string[], writes: string[]) => {
  const names = (xs: string[]) => [...new Set(xs.filter((t) => absent(pkg, t)).map((t) => appName(t.split(/[/.]/)[0])))].join(", "), r = names(reads), wr = names(writes);
  return [...(r ? [w("Can also read these apps if you add them later: {apps}.", { apps: r })] : []), ...(wr ? [w("Can also write to these apps if you add them later: {apps}.", { apps: wr })] : [])];
};
const useLabel = (use: string, problem?: string) => {
  const [app, key] = use.split("/");
  return w("Read your {app} › {key}", { app: appName(app), key }) + (problem ? ` (${problem})` : "");
};
/** A YouTube player brings Google's own hosts, which the app's list doesn't name; said wherever that list is. */
const embeds = (hosts: string[]) => (hosts.some((h) => /(^|\.)(youtube(-nocookie)?\.com|youtu\.be)$/.test(h)) ? [w("YouTube videos load only when you press play, and then also connect to Google.")] : []); // error-ok: picks which hosts get a notice; no error is involved
/** Other apps' lists it reads through `uses`; a tool id there (data.filter) is an offline function, not an app. */
const appUses = (uses: string[]) => uses.filter((x) => x.includes("/"));
/** What the app asks for, one line each: everything it declares, or (`more`) only what an update added. */
export const asked = (pkg: UtopiaPackage, more?: More | null): string[] => {
  const m = pkg.utopia, u: More = more ?? { permissions: permsAsked(m), hosts: m.hosts ?? [], connectors: connectorAsks(m), uses: m.uses ?? [], reads: m.reads ?? [], writes: m.writes ?? [], subscribes: m.subscribes ?? [], shares: m.shares ?? [], schedule: m.schedule ?? [] };
  return [
    ...u.permissions.map((p) => why(p)),
    ...(u.hosts.length ? [w("Load content from {hosts}", { hosts: u.hosts.join(", ") })] : []),
    ...embeds(u.hosts),
    ...u.connectors.map((c) => w("Use your {c} account (you connect it in Settings → Connections)", { c })),
    ...appUses(u.uses).filter((x) => !absent(pkg, x)).map((x) => useLabel(x, linkProblems(pkg)[x])),
    ...askLines({ reads: u.reads.filter((r) => !u.uses.includes(r.replace(".", "/")) && !absent(pkg, r)), writes: u.writes.filter((t) => !absent(pkg, t)), subscribes: u.subscribes.filter((t) => !absent(pkg, t)) }), // one list, one line
    ...later(pkg, [...appUses(u.uses), ...u.reads, ...u.subscribes], u.writes),
    ...(u.shares.length ? [w("It lets other apps you approve read: {keys}.", { keys: u.shares.join(", ") })] : []),
    ...u.schedule.flatMap((s) => scheduleOf(s) ?? []).map(scheduleText),
    ...(more || !m.assistant ? [] : [w(notesLine(m.assistant))]),
  ];
};
const NOUN: Record<string, string> = { camera: "camera", microphone: "microphone", files: "files", location: "location", contacts: "contacts", calendar: "calendar", notify: "notifications", health: "health data" };
/** The same asks in at most three short lines ("Details" shows the full list): device features, your other apps, AI and accounts. */
export const summary = (pkg: UtopiaPackage, more?: More | null): string[] => {
  const m = pkg.utopia, u: More = more ?? { permissions: permsAsked(m), hosts: m.hosts ?? [], connectors: connectorAsks(m), uses: m.uses ?? [], reads: m.reads ?? [], writes: m.writes ?? [], subscribes: m.subscribes ?? [], shares: [], schedule: [] };
  const dev = u.permissions.filter((p) => p !== "ai"), known = dev.filter((p) => NOUN[p]).map((p) => w(NOUN[p]));
  const device = [known.length && w("Uses your {list}", { list: known.join(", ") }), ...dev.filter((p) => !NOUN[p]).map(why), u.hosts.length && w("Load content from {hosts}", { hosts: u.hosts.join(", ") })]; // each thing by name, never "2 more"
  const apps = new Set([...appUses(u.uses), ...u.reads, ...u.writes, ...u.subscribes].map((x) => x.split(/[/.]/)[0]).filter((a) => !!library.get(a)));
  return [
    device.filter(Boolean).join(" · "),
    [apps.size && `${w("Works with {n} of your apps", { n: apps.size })}.`, ...later(pkg, [...appUses(u.uses), ...u.reads, ...u.subscribes], u.writes)].filter(Boolean).join(" "), // one line for apps, so the screen stays at three
    [u.permissions.includes("ai") && w("Uses AI with your key"), ...u.connectors.map((c) => w("Uses your {c} account", { c }))].filter(Boolean).join(". "),
    ...embeds(u.hosts),
  ].filter(Boolean);
};
/** Who made the copy on this device, in one line: signed by a publisher, shipped with Utopia, or not reviewed. */
export const publisher = (pkg: UtopiaPackage) => {
  const id = pkg.utopia.id, signer = library.signer(id), shipped = sameAsOneOf(startersNow(), library.get(id) ?? pkg); // the copy as it is kept: `pkg` may be it in the person's language
  return { ok: !!signer || shipped, text: signer ? w("Signed by publisher {p1}", { p1: fingerprint(signer) }) : shipped ? w("Comes with Utopia.") : w("Not signed: only open apps you trust.") };
};
