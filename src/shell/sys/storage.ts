import { moment } from "@utopia/util/say";
import { tell } from "@utopia/util/changes";
import { router } from "expo-router";
import { isWeb } from "@utopia/util/platform";
import { toast } from "@utopia/core/ui";
import { forgetFolder, leaveFolder, pickFolder } from "@utopia/sync/store";
import { secret, setSecret } from "@utopia/net/secrets";
import { keepStorage, storageState } from "@utopia/sync/persist";
import { sizeText } from "@utopia/sync/syncStatus";
import { webPasskeySupported } from "@utopia/sync/webPasskey";
import { BRAND } from "@utopia/util/brand";
import { asLink } from "@utopia/runtime/session/findcode";
import { connectorProblems, type Connector } from "@utopia/runtime/connector";
import { defaultRelay } from "@utopia/device/bundle";
import type { DavSecret } from "@utopia/sync/folder";
import { bringOver, comeOver, hasSynced, met, startingOver } from "@utopia/device/startOver";
import { library, pickText } from "@utopia/device/device";
import { nameForOthers } from "@utopia/runtime/descriptor";
import { plan } from "@utopia/device/backups";
import { isNostr } from "@utopia/sync/nostrRoute";
import { relayWarnings } from "@utopia/sync/syncWarn";
import { connectDrive, driveOn, forgetDrive, googleClientId, googleOn, myGoogleClient, parseGoogleClient, setGoogleClient, signInGoogle } from "@utopia/runtime/session/drive";
import { connectDrime, drimeOn, forgetDrime } from "@utopia/sync/drime";
import { googleKeys, googleOpens, lockWithPasskey, unlockWithPasskey } from "@utopia/sync/google";
import { addDevice, adding, answerAdding, radio, startNearby } from "@utopia/sync/nearbyHere";
import { leftShut, readable, setReadable } from "@utopia/sync/sealed";
import { loseAll } from "@utopia/sync/devicesync";
import { codeBits, codeLevel } from "@utopia/sync/devicekeys";
import { newCode } from "@utopia/runtime/session/sync";
import { command } from "../commands";
import { ops, provide, system } from "../capabilities";

import { w } from "../strings/localize";
import { ago, locale, t } from "../strings";
import { isOn } from "@utopia/util/switches";
import { fail, safe, lazyApp } from "./kit";
import { close, wantsKey } from "./removal";
import { others } from "./first";
import { harm, startAnew } from "./startover";
import { folderBusy } from "./sync";
import { ls } from "@utopia/util/store";
const app = lazyApp("storage");
const web = isWeb();
const s = (v: unknown) => String(v ?? "").trim(), one = (on: unknown, x: object = {}) => (on ? [x] : []);
const dav = () => JSON.parse(secret("dav") || "null") as DavSecret | null;
const folderName = () => ls().getItem("utopia:folderName") ?? (dav() ? new URL(dav()!.url).host : "");
const synced = () => w("✓ Synced {length} apps · {p2}", { length: library.ids().length, p2: new Date().toLocaleTimeString(locale()) });
const kept = { text: "" }; // what the browser says about keeping it, once asked
const keptText = () => kept.text || (web ? w("Checking…") : w("On this device. The system keeps it until you delete the app."));
let radios = false, locked = false; // this device can find others nearby; your Google account's data needs the code your other devices use
const onGoogle = () => library.syncConfig()?.relay === "google" && googleOn();
const usual = () => defaultRelay() || "nostr"; // "nostr": public Nostr relays, no server

/** What is in use now and when it last synced, read from what is stored (the mechanisms keep their own state). */
const inUse = () => {
  const at = (t: number) => (t ? w("last synced {p1}", { p1: moment(t) }) : w("not synced yet")), name = ls().getItem("utopia:folderName");
  if (library.syncConfig()?.relay === "google") return { mode: "google", text: w("Your Google account, {p1}", { p1: at(library.syncedAt()) }) };
  if (library.syncConfig()) return { mode: "relay", text: `${w("All your devices")}, ${at(library.syncedAt())}${library.syncedVia() ? ` (${w("by {via}", { via: library.syncedVia() })})` : ""}` };
  if (dav() || name) return { mode: "folder", text: `${driveOn() || drimeOn() ? name : `${dav() ? dav()!.connector?.name ?? "WebDAV" : w("Folder")} ${name ?? ""}`.trim()}, ${at(library.folderAt())}` };
  return { mode: "device", text: w("This device only: sync is off, nothing has left it") };
};

/** Lines under All your devices: the relay's size limit coming close, public Nostr relays as the only copy (syncWarn.ts). */
const warnings = () => {
  const c = library.syncConfig(), nostrOnly = !!c && isNostr(c.relay) && !folderName() && !library.folderAt();
  const stay = c ? [{ text: w("Keys and tokens stay on this device. On a new device, add them again.") }] : []; // the secrets decision (ADR 0108): secrets never sync
  return [...one(loseAll(c), { text: loseAll(c) }), ...stay, ...relayWarnings({ size: c && c.relay !== "google" && !isNostr(c.relay) ? library.relayFill() : null, nostrOnly, backupAt: plan().last?.at ?? 0 }).map((x) => ({
    text: x.kind === "size"
      ? w("Your synced data takes {pct}% of this relay's {limit} MB limit. Past it sync stops: remove large items or use a relay with a higher limit.", { pct: x.pct, limit: Math.round(x.limit / 1048576) })
      : w("Only the public Nostr relays hold your synced data, and they can forget what nobody has touched for a long time. Add a second place (a folder, or your own relay under More) or keep a backup. Last backup: {when}.", { when: x.backedUp ? ago(x.backedUp) : w("none yet") }),
  }))];
};

/** A sync round with the folder now; its outcome is the panel's status line. Once a folder is in use the relay steps aside. */
const folderNow = safe(async () => {
  const midway = startingOver()?.step === "folder", on = midway ? await bringOver() : await library.syncFolder(true); // starting over: the first round with the new folder
  if (on) library.setSync(null);
  return on ? w("✓ {length} apps in sync · {p2}", { length: library.ids().length, p2: new Date().toLocaleTimeString(locale()) }) + (midway ? ` · ${w("Settings › Devices says what is left to do.")}` : "") : w(library.folderBusy ? folderBusy : "Not connected");
});
/** What the move to the current key had to leave (ADR 0168), by name. */
const shut = () => { const l = leftShut(); return one(l.length, { text: w("No key on this device opens these files, or they aren't what their name says: {files}. They stay where they are and aren't used. Another of your devices may still open them: open Utopia there and sync.", { files: `${l.slice(0, 5).join(", ")}${l.length > 5 ? ` + ${l.length - 5}` : ""}` }) }); };
/** Another folder steps in: the others step aside, then it syncs. */
const into = (connect: () => Promise<unknown>) => connect().then(folderNow, fail);
/** A server was set up: a folder picked before is no longer the one in use, nor named as it. */
const leavePicked = async () => { if (ls().getItem("utopia:folderName")) await leaveFolder(); };
/** The same for an account sign-in, saying whether it connected: what was typed for it is cleared only then. */
const signIn = (connect: () => Promise<unknown>) => connect().then(async () => ({ ok: true, text: await folderNow() }), (e) => ({ ok: false, text: fail(e) }));

/** Sync under `code` if it opens what's in your Google account; otherwise this device needs the code your others use. */
const useCode = async (code: string) => {
  if (!(await googleOpens(code))) {
    locked = true;
    const keys = web && (await webPasskeySupported()) ? await googleKeys() : [];
    return keys.length ? w("Your other devices' data is here: unlock it with your passkey, or type their sync code.") : w("Your other devices' data is here: type their sync code, or scan it (Pair on the other device).");
  }
  if (code === library.vaultCode()) library.setSync({ relay: "google", code });
  else if (!(await comeOver({ relay: "google", code }))) return "";
  forgetDrive(); // one place at a time: a folder steps aside
  void forgetFolder();
  locked = false;
  await (startingOver() ? bringOver() : library.sync(true));
  tell();
  return synced();
};
/** Your own Google OAuth client: Google Cloud's JSON, pasted or picked. True once saved. */
const saveClient = (text: string | null) => {
  if (!text) return false;
  setGoogleClient(parseGoogleClient(text));
  toast(w("Google client saved: your other devices get it on their next sync"));
  return true;
};

/**
 * Settings › Storage: this device, all your devices (encrypted sync), your Google account, or a folder. One place at a time.
 * With `only` it is just the "All your devices" panel; with `join` (the welcome's "I have my sync code") just the box for the code.
 */
/** What letting a device in means; the way by a shared workspace is named only while that is switched on. */
const warned = () => {
  const on = isOn("workspaceShareAndHandOver"), both = (all: string, instead: string) => (on ? `${all} ${instead}` : all);
  return {
    pairWarn: both(w("Whoever scans this can see, change and share everything of yours."), w("For a child or an employee, invite their device to a workspace instead.")),
    addWarn: both(w("Whoever holds this device can see, change and share everything of yours."), w("For a child or an employee, invite it to a workspace instead.")),
  };
};
/** Pair on a device whose data is nowhere else: showing the code alone would leave it waiting for nothing. `begun`: Pair turned it on; `ending`: the code was closed, and a last round looks whether a device joined. */
let begun = false, ending = false;
const offAgain = () => w("Sync is off again: no other device had joined. Tap Pair to try again.");
const starting = () => one(ending || (!library.syncConfig() && !library.folderAt() && !folderName() && !others()));
provide("storage", "Where your data lives: what is in use, the folder, Google Drive or Drime, nearby pairing, your Google account and its sync code; /storage?only=relay is just the pair step; `starting`: sync is off, so Pair turns it on here too, until the code is closed with no device joined", (p) => {
  const name = folderName(), drive = driveOn(), drime = drimeOn(), id = googleClientId(), mine = myGoogleClient(), on = onGoogle();
  return {
    refused: one(refused), whole: one(!p?.only && !p?.join), only: one(p?.only), starting: starting(), joining: one(p?.join),
    ...warned(), typeKey: one(wantsKey()),
    harm: harm(), inUse: inUse().text, kept: keptText(),
    folderSub: t("storage.folderSub"), readable: readable(),
    choose: name && !drive && !drime ? w("Change folder") : w("Choose folder"),
    folder: name ? [{ name, forget: drive ? w("Disconnect Google Drive") : drime ? w("Disconnect Drime") : w("Forget the folder") }] : [],
    drive: { label: drive ? w("Google Drive connected") : w("Connect Google Drive"), ready: web && !!id && !drive },
    driveNote: one(!drive, { text: !web ? w("Google Drive sign-in works on the web for now.") : !id ? w("Google Drive needs your Google client: add it under Your Google account.") : w("A folder named Utopia: Utopia sees only its own files.") }),
    drime: one(!drime && !web),
    drimeNote: one(drime || web, { text: drime ? w("Drime connected. Utopia keeps its files in a folder named Utopia in your Drime.") : w("Drime works in the phone app: Drime lets browsers reach it only from its own site.") }),
    warn: warnings(), shut: shut(),
    radios: one(radios, { near: library.nearbyOn() }), unpaired: one(radios && !library.syncConfig()),
    addClosed: one(radios && library.nearbyOn() && library.syncConfig() && !adding()), addOpen: one(adding()), addAsk: one(adding()?.claim, { claims: t("pair.claims", { name: adding()?.claim ?? "" }) }),
    hasClient: !!id, noClient: one(!id), withClient: one(id),
    mine: one(mine, { sub: mine && `${mine.client_id.slice(0, 12)}… · ${mine.type}` }), notMine: one(!mine, { hint: web ? w("Your Google web client JSON (Google Cloud › Credentials › Download JSON)") : w("Your Google iOS client id (bundle id {id}), or its JSON", { id: BRAND.id }) }),
    signedOut: one(!on && !locked), locked: one(!on && locked), web: one(web),
    signedIn: one(on, { sub: `${on ? library.vaultCode() : ""} · ${w("Write it down: if you lose every device, it opens your data on a new one")}`, pair: on ? asLink(`utopia-sync:${JSON.stringify({ relay: "google", code: library.vaultCode() })}`, BRAND.domain) : "" }),
  };
}, {
  reset: () => void (answerAdding(null), close(), (locked = refused = false), storage.ops!.pairEnd({})), // on opening and on leaving
  warm: async () => {
    radios = !!(await radio());
    if (web) await keepStorage().then(storageState).then((x) => void (kept.text = `${x.persistent ? w("Kept: the browser won't delete it when space runs low.") : w("Not guaranteed: the browser may delete it when space runs low or after a long time away.")}${x.used != null ? ` ${x.quota ? w("{used} used of {quota}.", { used: sizeText(x.used), quota: sizeText(x.quota) }) : w("{used} used.", { used: sizeText(x.used) })}` : ""}`));
  },
});
let made = "", refused = false; // the last code "New" made here; whether nobody was found under the one typed
/** Takes a typed code once somebody was found under it. Looked at before anything changes: under another code this device would leave its place on the list of devices, and the code it had would be gone. */
const take = async (relay: string, code: string, join: unknown) => {
  const there = code === library.vaultCode() || !(join || hasSynced()) || (await safe(() => met(relay, code))());
  return (refused = there !== true) ? there || `✗ ${w("No other device was found under this sync code. Look for a typing mistake, or sync the other device first. This device keeps the code it had, and nothing was sent.")}` : (await comeOver({ relay, code })) || "";
};
/** What is handed on: the code in use, once there is one. The field may still hold one that was refused, or typed and never looked at. */
const inHand = (a: Record<string, unknown>) => { const c = library.syncConfig(); return { relay: c && c.relay !== "google" ? c.relay : s(a.relay), code: refused || c || hasSynced() ? library.vaultCode() : s(a.code) }; };
ops("storage", {
  devices: ["Open Settings › Devices, where starting over begins", "", () => void router.push("/settings/devices")],
  device: ["Keep your data on this device only: sync off", "", async () => (library.setSync(null), void (await command("storage_local")))],
  pickFolder: ["Choose a folder to sync into; returns a status line", "", () => into(() => pickFolder().then(() => (forgetDrive(), forgetDrime()))), "string"],
  drive: ["Sign in to Google Drive and sync into it; returns {ok, text}", "", () => signIn(() => connectDrive(googleClientId()).then(() => forgetDrime())), "object"],
  drime: ["Connect Drime with a token and sync into it; returns {ok, text}", "token:string", (a) => signIn(() => connectDrime(String(a.token ?? "")).then(() => (forgetDrive(), setSecret("dav", "")))), "object"],
  dav: ["Sync into a WebDAV address (user:pass@host allowed); empty disconnects; returns a status line", "url:string", (a) => {
    const text = s(a.url), was = dav();
    if (!text && was?.connector) return folderNow(); // the field is empty by itself then
    try {
      const u = new URL(text), user = decodeURIComponent(u.username), pass = decodeURIComponent(u.password);
      u.username = u.password = "";
      if (user || was?.connector || was?.url !== u.href) setSecret("dav", JSON.stringify({ url: u.href, user, pass })); // the field shows no login: the same address keeps it
    } catch {
      if (text) return w("✗ That isn't a web address");
      setSecret("dav", "");
      return w(w("Not connected"));
    }
    forgetDrive(); forgetDrime(); return into(leavePicked);
  }, "string"],
  connector: ["Any HTTP storage: a connector's JSON (S3, WebDAV, your own server) and the account's key (user:secret for AWS); returns a status line", "json:string key:string", (a) => {
    let c: Connector;
    try { c = JSON.parse(s(a.json)); } catch { return w("✗ That isn't JSON"); }
    const bad = connectorProblems(c)[0] ?? (c.base === "ask" ? w("write the storage's address in base") : !["list", "get", "put"].every((o) => c.ops[o]) ? w("it needs list, get and put ops") : "");
    if (bad) return `✗ ${bad}`;
    const k = s(a.key), i = k.indexOf(":"), split = c.auth.type === "basic" && i > 0;
    setSecret("dav", JSON.stringify({ url: c.base, user: split ? k.slice(0, i) : "", pass: split ? k.slice(i + 1) : k, connector: c } satisfies DavSecret));
    forgetDrive(); forgetDrime(); return into(leavePicked);
  }, "string"],
  routes: ["The order sync tries its routes and the addresses of your devices to try (host:port; empty: the default order)", "routes:string addrs:string", (a) => {
    library.setRoutes(s(a.routes)); library.peers.setManual(s(a.addrs).split(/[\s,]+/).filter(Boolean)); return `✓ ${w("Sync tries: {routes}", { routes: library.routes().join(" → ") })}`;
  }, "string"],
  folderSync: ["Sync with the folder now; returns a status line", "", folderNow, "string"],
  readable: ["Keep files readable (not sealed), or seal them again", "", () => (setReadable(!readable()), folderNow().then(() => undefined))],
  forget: ["Forget the folder", "", () => forgetFolder().then(() => w(w("Not connected"))), "string"],
  newCode: ["Make a new sync code", "", () => ((refused = false), (made = newCode())), "string"],
  oldCode: ["Back to the sync code this device uses, after nobody was found under the one typed", "", () => ((refused = false), library.vaultCode()), "string"],
  relaySync: ["Sync through a relay under a code (one place at a time); empty fields turn sync off; `join`: it is another device's code; a typed code nobody syncs under changes nothing; returns a status line", "relay:string code:string key?:string join?:boolean", async (a) => {
    const relay = s(a.relay), code = s(a.code); begun = ending = refused = false;
    if (!relay && code && library.folderAt() && code !== library.vaultCode()) return (await comeOver({ relay, code })) ? w("Settings › Devices says what is left to do.") : ""; // the new code of a folder
    if (!relay || !code) return (await command("sync_off"), w("Sync off"));
    if (isNostr(relay) && codeLevel(code) === "weak") return w("This sync code is easy to guess (about {bits} bits), and public relays would hold your data. Nothing was sent: use Make a code, or a long phrase.", { bits: codeBits(code) }); // warn before anything reaches a public relay
    if (code === made && code !== library.vaultCode() && hasSynced()) return startAnew(relay, a.key); // nobody has this code yet, so there is nothing to come over to: this device begins (startover.ts)
    const taken = await take(relay, code, a.join);
    if (taken !== true) return taken;
    tell(); // sync is on from here: the screen shows it now, not after the first round
    void startNearby(); forgetDrive(); void forgetFolder(); // (nearby: its tag comes from the code)
    const weak = codeLevel(code) === "weak" ? ` · ${w("This sync code is easy to guess (about {bits} bits). Anyone who guesses it can read your synced data. Use Make a code, or a long phrase.", { bits: codeBits(code) })}` : ""; // a typed code only warns: a pairing link is never refused
    return (await safe(async () => (await bringOver(), tell(), synced() + (startingOver() ? ` · ${w("Settings › Devices says what is left to do.")}` : "")))()) + weak; // a failure keeps its warning too
  }, "string"],
  pair: ["The pairing link for a relay and code; where sync was already in use, always for the code in use", "relay:string code:string", (a) => asLink(`utopia-sync:${JSON.stringify(inHand(a))}`, BRAND.domain), "string"],
  pairOn: ["Turn sync on for the pair step, until pairEnd; returns a status line", "relay:string code:string", async (a) => {
    const round = storage.ops!.relaySync({ ...a, ...inHand(a) }); begun = true;
    const said = await round;
    return begun || ending || library.syncConfig() ? said : offAgain();
  }, "string"],
  pairEnd: ["The pairing code was closed: sync goes off again if pairOn turned it on and no device joined; returns the status line", "text?:string", async (a) => {
    if (!begun || !library.syncConfig()) return (begun = false), s(a.text);
    begun = false; ending = true;
    await library.sync().catch(() => undefined); // one that has just joined may not have been heard yet
    if (!ending) return s(a.text); else ending = false; // Pair or Sync now was tapped meanwhile
    if (others()) return synced();
    await command("sync_off"); tell(); return offAgain();
  }, "string"],
  nearby: ["Find other devices nearby, or stop", "on:boolean", async (a) => void (await command("nearby", { on: !!a.on }))],
  pairNearby: ["Wait for one of your devices to pair; returns {code, text}", "code?:string", async (a) => {
    const r = await command("pair_device"), ok = r.ok && !!library.syncConfig();
    if (ok) tell(); return { code: library.syncConfig()?.code ?? s(a.code), text: !r.ok ? `✗ ${r.text}` : ok ? `✓ ${r.text}` : r.text };
  }, "object"],
  addDevice: ["Let one new device nearby get your sync, for two minutes; returns a status line", "", async () => t(`pair.${await addDevice()}` as const), "string"],
  addAnswer: ["The number the new device shows; empty closes Add a device", "number?:string", (a) => answerAdding(s(a.number) || null)],
  scan: ["Open the QR scanner", "", () => router.push("/scan")],
  join: ["Join a sync from a pairing link, then open its app; returns an error line if it fails", "link:string", (a) => library.join(String(a.link ?? ""), nameForOthers()).then((c) => (tell(), router.push({ pathname: "/app/[id]", params: { id: c.app } }), ""), fail), "string"],
  signIn: ["Sign in to your Google account and sync with it; returns a status line", "", safe(async () => (await signInGoogle(googleClientId()), useCode(library.vaultCode()))), "string"],
  unlock: ["Unlock your Google account's data with a passkey", "", safe(async () => { const c = await unlockWithPasskey(); return c ? useCode(c) : w("No passkey answered: type the sync code from your other device."); }), "string"],
  useCode: ["Unlock your Google account's data with the sync code of your other devices", "code:string", safe((a) => useCode(s(a.code))), "string"],
  googleSync: ["Sync with your Google account now", "", safe(() => useCode(library.vaultCode())), "string"],
  passkey: ["Lock your Google account's data with a passkey", "", safe(async () => ((await lockWithPasskey(library.vaultCode())) ? w("✓ Your passkey unlocks your data on your other devices now") : w("This browser or passkey can't do that (no PRF): your sync code still works everywhere."))), "string"],
  signOut: ["Sign out of Google; the data stays in your account and here", "", async () => { const r = await command("sign_out_google"); return r.ok ? w("Signed out. Your data stays in your Google account and on this device.") : `✗ ${r.text}`; }, "string"],
  client: ["Save your own Google OAuth client (Google Cloud's JSON, pasted)", "text:string", (a) => saveClient(s(a.text)), "boolean"],
  clientFile: ["Save your own Google OAuth client from a picked file", "", () => pickText().then(saveClient), "boolean"],
  clientDrop: ["Forget your own Google OAuth client", "", () => setGoogleClient(null)],
});
export const storage = system("storage", app, () => {
  const now = inUse(), c = library.syncConfig(), d = dav();
  const relay = c && c.relay !== "google" ? c.relay : usual(); // "google": Your Google account's own panel
  return {
    pick: now.mode, relay, code: c?.code ?? library.vaultCode(),
    routes: library.routes().join(", "), addrs: library.peers.manual().join(", "),
    dav: d && !d.connector ? d.url : "",
    more: drimeOn() || !!d, rmore: relay !== usual(), gmore: !!myGoogleClient(),
    fstate: library.folderAt() ? "" : w("Not connected"), rstate: library.syncedAt() ? "" : w("Not set up"), // "last synced" is said once, in the In use line
    gstate: "",
  };
});
