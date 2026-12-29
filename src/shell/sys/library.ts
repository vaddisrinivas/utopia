// Shared capabilities for the screens that list and act on your apps (home, app lists): the installed apps with their look and use,
// folders, pinned games, what is new (the feed), where sync stands, opening a route, and what the app menu does.
import { byRecord } from "@utopia/sync/conflicts";
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { Dimensions, Platform } from "react-native";
import { openOut } from "@utopia/util/openOut";
import { waLink } from "@utopia/blocks/india";
import { toast } from "@utopia/core/ui";
import { hasLocked, showData } from "@utopia/runtime/shut";
import { inbox } from "@utopia/ai/inbox";
import { pinnedGames } from "../../games/hub";
import { undoEdit } from "@utopia/ai/aiedit";
import { library, linkFor, native, QR_MAX, sharePackage, webBase } from "@utopia/device/device";
import { unlockFirst } from "@utopia/device/ownLock";
import { shareLinkOf } from "@utopia/device/shareScope";
import { stackOf } from "@utopia/ai/here";
import { archived, clearIconOverride, comingUp, deleteFolder, iconOverride, setIconOverride, folderCover, folderOf, folders, bigWidgets, gridMetrics, homeCards, homeStyle, installed, isToday, hasSamples, moveTo, newFolder, renameFolder, setArchived, showLabels, togglePin, when } from "@utopia/device/home";
import { rev } from "@utopia/spec/sign";
import { UserError } from "@utopia/util/say";
import { plainHome, shownApps } from "@utopia/device/modes";
import { managers } from "@utopia/net/manage";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { awayOf, hideAway, parked, saveResume } from "@utopia/device/resume";
import { soloLive } from "@utopia/device/solo";
import { isTV } from "@utopia/util/tv";
import { scoped } from "@utopia/device/workspace";
import { ops, provide } from "../capabilities";
import { clearSamples } from "../demo";
import { real } from "@utopia/runtime/demoData";
import "./nav";
import { page } from "@utopia/device/page";
import { isEditing } from "./page";
import { TOOLS_ID, shelve } from "../Folders";
import { ago, locale, t } from "../strings";
import { localize, nm, w } from "../strings/localize";
import { removeApp } from "@utopia/device/undo";
import { tell } from "@utopia/util/changes";
import { afterHome } from "@utopia/util/lazyLib";
import { tile } from "./kit";
import { STATE, stateLabel } from "./sync";

const mine = () => scoped(shownApps(installed())).map((a) => localize(a)); // the mode on may show only some, and the open workspace (ADR 0062) only its own
const ranked = () => { const use = library.usage(); return mine().sort((a, b) => (use[b.utopia.id]?.n ?? 0) - (use[a.utopia.id]?.n ?? 0) || (use[b.utopia.id]?.at ?? 0) - (use[a.utopia.id]?.at ?? 0)); };
const rowOf = (a: UtopiaPackage, folder = "", fav = false) => {
  const id = a.utopia.id, u = library.usage()[id];
  return { id, name: a.name, ...tile(a), pinned: library.pinned().includes(id), archived: archived().includes(id), folder, loose: !folder, fav, uses: u?.n ?? 0, at: u?.at ?? 0, ago: u ? ago(u.at) : "" };
};
const find = (id: unknown) => { const a = library.get(String(id)); if (!a) throw new Error(w("No such app")); return a; };

const rows = () => {
  const all = ranked(), at = new Map(shelve(all).shelves.flatMap((f) => f.apps.map((id) => [id, f.id] as const))), live = all.filter((a) => !archived().includes(a.utopia.id) && !at.has(a.utopia.id)), pins = live.filter((a) => library.pinned().includes(a.utopia.id));
  const fav = new Set((pins.length ? pins : live).slice(0, 4).map((a) => a.utopia.id));
  const here = onScreen(), all2 = all.map((a) => ({ ...rowOf(a, at.get(a.utopia.id), fav.has(a.utopia.id)), here: here(a.utopia.id) })), rec = new Set(recentOf(all2).map((r) => r.id));
  return all2.map((r) => ({ ...r, recent: rec.has(r.id) }));
};
/** An app shows once on Home: one already there as a card, or listed by the sidebar, has no icon too (Edit Home shows them all). */
const onScreen = () => {
  if (isEditing() || homeStyle() !== "springboard" || isTV()) return () => false;
  if (Dimensions.get("window").width >= 600) return () => true; // the sidebar lists every app
  const cards = new Set(page.get().flatMap((b) => (b.type === "widget" ? [b.app] : [])));
  return (id: string) => cards.has(id);
};
/** The six most recently used apps that are not pinned or in a folder: each app shows once on Home (pinned, else recent, else the grid). */
const recentOf = (r: (ReturnType<typeof rowOf> & { here: boolean })[]) => r.filter((x) => x.at && x.loose && !x.fav && !x.archived && !x.here).sort((a, b) => b.at - a.at).slice(0, 6);
provide("apps", "Installed apps, most used first: id, name, icon, glyph, color, url (its look on the home), pinned, archived, folder (id, or empty) and loose, fav (the dock: pinned, else the 4 most used), recent (shown under Recent, not in the grid), here (already on Home as a card or in the sidebar), uses, at (last used), ago", rows);
provide("folders", "Home folders (yours, then Tools, worked out): id, name, cover image, tools (the built-in one), count, apps", () =>
  shelve(ranked()).shelves.map((f) => ({ id: f.id, name: f.name, cover: folderCover(f.id) ?? "", tools: f.id === TOOLS_ID, count: f.list.length, apps: f.list.map((a) => rowOf(a, f.id)) })));
provide("pinnedGames", "Games pinned to the home: key, name, accent colour", () => pinnedGames().map((g) => ({ key: g.key, name: g.name, accent: g.accent })));
provide("syncStatus", "Where your data is now: state (uploaded, device, waiting, conflicted), icon, label with the pending count, tone, and the route a tap opens", () => {
  const st = library.dataState(), tone = st.state === "uploaded" ? "good" : st.state === "device" ? "muted" : st.state === "waiting" ? "warn" : "bad";
  return { state: st.state, icon: STATE[st.state].icon, tone, label: stateLabel(st), to: st.state === "conflicted" ? "/conflicts" : "/settings/sync", warn: st.state === "conflicted" || st.state === "waiting" ? [{}] : [] }; // `warn`: only a state that needs you shows on the home (Settings › Storage keeps the rest)
});
let drawn: boolean | undefined; // Home's sample row comes once Home is drawn and at rest, so it never slides under a finger
const atRest = () => { if (drawn === undefined) { drawn = false; afterHome(() => { drawn = true; tell(); }); } return false; };
provide("feed", "What is new for the home: day and date, news (unseen inbox, open conflicts), dated items soon, cards and widgets from apps, what you missed while away, parked apps, recent apps, the grid's cell size, the wallpaper and whether sample data is shown", () => {
  const apps = mine(), use = library.usage(), plain = plainHome(), put = archived(), rank = ranked().filter((a) => !put.includes(a.utopia.id)), ids = new Set(rank.map((a) => a.utopia.id));
  const news = library.inbox().filter((n) => !n.info && n.at > Number(globalThis.localStorage.getItem("utopia:inboxSeen") ?? 0)).length + byRecord(library.conflicts().filter((c) => !c.done)).length + inbox.waiting().length; // a step an agent waits on counts until it is answered
  const away = awayOf({ inbox: library.inbox(), changed: (since) => library.ids().filter((id) => library.history(id)[0]?.why === "Before a sync" && library.history(id)[0].at > since) });
  const soon = plain ? [] : comingUp(apps), m = gridMetrics(), now = new Date(), one = soloLive(library.get);
  return {
    day: now.toLocaleDateString(locale(), { weekday: "long" }), date: now.toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short" }),
    news, today: soon.filter((x) => isToday(x.date)).length, note: news || soon.some((x) => isToday(x.date)) ? [{}] : [], tvRow: isTV() ? [{}] : [], tv: isTV(), cell: isTV() ? 220 : m.min, icon: isTV() ? 88 : m.icon,
    soon: soon.map((x) => ({ key: x.key, id: x.app.utopia.id, entry: x.entry, text: x.text, line: `${when(x.date)} · ${x.app.name}` })),
    managed: managers().flatMap((m) => (m.rules && !m.free ? [{ line: w("Managed by {name} · {group}", { name: m.rules.by, group: m.rules.name }) }] : [])),
    sample: hasSamples() && (drawn || atRest()) ? [{}] : [],
    compact: Dimensions.get("window").width < 600 ? [{}] : [], // the sidebar (medium and up) has the one search box
    cards: plain ? [] : homeCards(apps).map((x) => ({ id: x.app.utopia.id, title: x.title, screen: x.to.screen ?? "", ...tile(x.app), line: x.stats.map((s) => `${s.value} ${s.label}`.trim()).join(" · ") })),
    away: away ? [{ since: away.since, text: [away.inbox ? w("{n} new in your inbox", { n: away.inbox }) : "", away.changed.length ? w("{n} apps changed on your other devices", { n: away.changed.length }) : ""].filter(Boolean).join(" · ") }] : [],
    parked: parked().flatMap((p) => (ids.has(p.app) ? [{ id: p.app, name: apps.find((a) => a.utopia.id === p.app)!.name, note: p.note }] : [])),
    recent: recentOf(rows()),
    style: homeStyle(), labels: showLabels(), big: bigWidgets(), back: one && library.get(one) ? [{ id: one, name: library.get(one)!.name }] : [],
  };
});

const share = async (a: UtopiaPackage) => {
  const url = linkFor(a);
  try {
    if (Platform.OS === "web" && navigator.share) try { return await navigator.share({ title: a.name, url }); } catch (e) { if ((e as Error).name === "AbortError") return; } // a sheet that failed: the link is copied instead
    toast(t((await Clipboard.setStringAsync(url)) === false ? "menu.copyFailed" : "menu.copied")); // a browser that refuses answers false
  } catch { toast(t("menu.copyFailed")); }
};
ops("library", {
  open: ["Open an installed app, on one of its screens or at one of its entries (`<list>:<id>`, or a reminder's id) if given", "id:string screen?:string entry?:string", (a) => void (a.screen ? router.push({ pathname: "/app/[id]/[screen]", params: { id: String(a.id), screen: String(a.screen) } }) : router.push({ pathname: "/app/[id]", params: { id: String(a.id), ...(a.entry ? { entry: `${Date.now()}:${String(a.entry)}` } : {}) } }))],
  pin: ["Pin an app to the home", "id:string", (a) => void (!library.pinned().includes(String(a.id)) && (togglePin(String(a.id)), toast(t("menu.pinned", { app: find(a.id).name }))))],
  unpin: ["Unpin an app from the home; its toast has Undo", "id:string", (a) => {
    const id = String(a.id), before = library.pinned().slice(0, library.pinned().indexOf(id) + 1).reverse(); // it and those in front of it: pinned again in turn, each is back in its place
    if (!before.length) return;
    togglePin(id);
    toast(t("menu.unpinned", { app: find(id).name }), () => before.forEach((x) => { const on = library.pinned().includes(x); if (on) togglePin(x); if (on || x === id) togglePin(x); }));
  }],
  archive: ["Archive an app (search still finds it) or bring it back; its toast has Undo", "id:string on:boolean", (a) => { setArchived(String(a.id), !!a.on); toast(a.on ? w("Archived {name}: search still finds it", { name: find(a.id).name }) : w("Unarchived {name}", { name: find(a.id).name }), () => setArchived(String(a.id), !a.on)); }],
  remove: ["Remove an app; its toast has Undo", "id:string", (a) => { const x = find(a.id); toast(w("Removed {name}", { name: nm(x) }), removeApp(x.utopia.id)); }],
  share: ["Share an app's link (the share sheet, else copied)", "id:string", (a) => share(find(a.id))],
  whatsapp: ["Share an app's link on WhatsApp: its chat list opens with the message typed in, nothing is sent", "id:string", (a) => openOut(waLink("", `${nm(find(a.id))}\n${linkFor(find(a.id))}`))],
  shareFile: ["Share an app as a file", "id:string", (a) => sharePackage(find(a.id))],
  qr: ["An app's link, for a QR code: with `data`, with its data in it, or nothing when that is too large; `live`, once the person said yes: starts a live share and gives its link", "id:string data?:boolean live?:boolean", async (a) => {
    const id = String(a.id), app = find(id), url = linkFor(app, a.data ? await unlockFirst(id, () => showData(id, "sent", real(app, library.data(id)))) : undefined);
    if (url.length <= QR_MAX) { if (a.data && hasLocked(id, library.data(id))) toast(w("Not in this link: locked entries.")); return url; }
    if (a.data) return a.live ? shareLinkOf(id) : "";
    const own = rev({ ...app, utopia: { ...app.utopia, rev: undefined } }); // from what is in it, not what it claims
    if ((await (await import("@utopia/runtime/bundled")).catalog()).some((p) => p.utopia.id === id && rev(p) === own)) return `${webBase()}/app/${id}`;
    throw new UserError("Too large for a QR: share it as a link or a file");
  }, "string"],
  park: ["Park the open app with a note, and leave it: it comes back where it was left", "id:string note?:string", (a) => {
    const stack = stackOf(String(a.id)), name = nm(find(a.id));
    if (!stack) throw new Error(w("Open {name} first", { name }));
    saveResume(String(a.id), stack, String(a.note ?? "").trim() || w("Parked"));
    toast(w("Parked {name}", { name }));
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }],
  clearSamples: ["Remove every app's sample rows; its toast has Undo", "", () => clearSamples()],
  undoAiEdit: ["Put an app back as it was before its last AI edit", "id:string", (a) => { undoEdit(String(a.id)); toast(w("{name} is back as before the AI edit", { name: find(a.id).name })); }],
  lock: ["Lock an app's data behind this device's own check, or turn the lock off", "id:string on:boolean", async (a) => {
    if (!(await library.setLock(String(a.id), !!a.on))) throw new Error(w("{name} didn't open: the check didn't pass", { name: find(a.id).name }));
    toast(a.on ? w("Locked {name}", { name: find(a.id).name }) : w("{name} isn't locked now", { name: find(a.id).name }));
  }],
  icon: ["Give an app an icon of its own: an emoji, a photo (`photo`), a colour, or `reset` to its own", "id:string emoji?:string color?:string photo?:boolean reset?:boolean", async (a) => {
    const id = String(a.id), cur = iconOverride(id), color = a.color ? String(a.color) : cur?.color;
    if (a.reset) return clearIconOverride(id);
    const image = a.photo ? await native("pickImage", { camera: true }, "utopia").catch(() => null) : null; // nothing when cancelled or photos aren't allowed
    if (a.photo && typeof image !== "string") return;
    setIconOverride(id, image ? { image: image as string, color } : a.emoji ? { emoji: String(a.emoji), color } : { ...cur, color });
  }],
  grant: ["Allow an app's contributions (its home card, shared types)", "id:string", (a) => void (library.granted(String(a.id)) || library.grant(String(a.id)), tell())],
  revoke: ["Stop allowing an app's contributions", "id:string", (a) => void (library.revoke(String(a.id)), tell())],
  move: ["Put an app in a folder, or (no folder) out of its folder; its toast has Undo", "id:string folder?:string", (a) => { const was = folderOf(String(a.id))?.id; moveTo(String(a.id), a.folder ? String(a.folder) : undefined); toast(a.folder ? w("Moved {name} to {name2}", { name: find(a.id).name, name2: folders().find((f) => f.id === a.folder)?.name ?? "" }) : w("Moved {name} out", { name: find(a.id).name }), () => moveTo(String(a.id), was)); }],
  newFolder: ["Make a folder, with an app in it if given", "name:string id?:string", (a) => void newFolder(String(a.name), ...(a.id ? [String(a.id)] : []))],
  renameFolder: ["Rename a folder", "id:string name:string", (a) => renameFolder(String(a.id), String(a.name))],
  deleteFolder: ["Delete a folder (its apps stay); its toast has Undo", "id:string", (a) => { const f = folders().find((x) => x.id === a.id); if (f) toast(t("menu.deletedFolder", { folder: f.name }), deleteFolder(f.id)); }],
  seen: ["Hide the 'while you were away' line", "since:number", (a) => hideAway({ since: Number(a.since), inbox: 0, changed: [], parked: 0 })],
});
