import { tell } from "../undo";
import { router } from "expo-router";
import { Platform } from "react-native";
import { toast } from "../../renderer/ui";
import { forgetFolder, pickFolder } from "../../../packages/native/store";
import { secret, setSecret } from "../../../packages/native/secrets";
import { keepStorage, storageState } from "../../../packages/native/persist";
import { webPasskeySupported } from "../../../packages/native/webPasskey";
import { BRAND } from "../../brand";
import { connectorProblems, type Connector } from "../../utopia/connector";
import { defaultRelay } from "../../utopia/bundle";
import type { DavSecret } from "../../utopia/folder";
import { library, pickText } from "../../utopia/device";
import { connectDrive, driveOn, forgetDrive, googleClientId, googleOn, myGoogleClient, parseGoogleClient, setGoogleClient, signInGoogle } from "../../utopia/drive";
import { connectDrime, drimeOn, forgetDrime } from "../../utopia/drime";
import { googleKeys, googleOpens, lockWithPasskey, unlockWithPasskey } from "../../utopia/google";
import { radio, startNearby } from "../../utopia/nearbyHere";
import { newCode } from "../../utopia/sync";
import { command } from "../commands";
import app from "../../../apps/system/storage.utopia.json";
import { seeded, type Sys } from "./kit";

const ls = () => globalThis.localStorage, web = Platform.OS === "web";
const s = (v: unknown) => String(v ?? "").trim(), one = (on: unknown, x: object = {}) => (on ? [x] : []);
const dav = () => JSON.parse(secret("dav") || "null") as DavSecret | null;
const folderName = () => ls().getItem("utopia:folderName") ?? (dav() ? new URL(dav()!.url).host : "");
const when = (t: number, none: string) => (t ? `Last synced ${new Date(t).toLocaleString()}` : none);
const synced = () => `✓ Synced ${library.ids().length} apps · ${new Date().toLocaleTimeString()}`;
const fail = (e: unknown) => `✗ ${(e as Error).message}`;
const mb = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(0.1, n / 1e6).toFixed(1)} MB`);
const kept = { text: web ? "Checking…" : "On this device. The system keeps it until you delete the app." };
let radios = false, locked = false; // this device can find others nearby; your Google account's data needs the code your other devices use
const onGoogle = () => library.syncConfig()?.relay === "google" && googleOn();
const usual = () => defaultRelay() || "nostr"; // "nostr": public Nostr relays, no server

/** What is in use now and when it last synced, read from what is stored (the mechanisms keep their own state). */
const inUse = () => {
  const at = (t: number) => (t ? `last synced ${new Date(t).toLocaleString()}` : "not synced yet"), name = ls().getItem("utopia:folderName");
  if (library.syncConfig()?.relay === "google") return { mode: "google", text: `Your Google account, ${at(library.syncedAt())}` };
  if (library.syncConfig()) return { mode: "relay", text: `All your devices, ${at(library.syncedAt())}${library.syncedVia() ? ` (by ${library.syncedVia()})` : ""}` };
  if (dav() || name) return { mode: "folder", text: `${driveOn() || drimeOn() ? name : `${dav() ? dav()!.connector?.name ?? "WebDAV" : "Folder"} ${name ?? ""}`.trim()}, ${at(library.folderAt())}` };
  return { mode: "device", text: "This device only, nothing leaves it" };
};

/** A sync round with the folder now; its outcome is the panel's status line. Once a folder is in use the relay steps aside. */
const folderNow = async () => {
  try {
    const on = await library.syncFolder(true);
    if (on) library.setSync(null);
    return on ? `✓ ${library.ids().length} apps in sync · ${new Date().toLocaleTimeString()}` : "Not connected";
  } catch (e) {
    return fail(e);
  }
};
/** Another folder steps in: the others step aside, then it syncs. */
const into = (connect: () => Promise<unknown>) => connect().then(folderNow, fail);
/** The same for an account sign-in, saying whether it connected: what was typed for it is cleared only then. */
const signIn = (connect: () => Promise<unknown>) => connect().then(async () => ({ ok: true, text: await folderNow() }), (e) => ({ ok: false, text: fail(e) }));

/** Sync under `code` if it opens what's in your Google account; otherwise this device needs the code your others use. */
const useCode = async (code: string) => {
  if (!(await googleOpens(code))) {
    locked = true;
    const keys = web && (await webPasskeySupported()) ? await googleKeys() : [];
    return keys.length ? "Your other devices' data is here: unlock it with your passkey, or type their sync code." : "Your other devices' data is here: type their sync code, or scan it (Pair on the other device).";
  }
  library.setSync({ relay: "google", code });
  forgetDrive(); // one place at a time: a folder steps aside
  void forgetFolder();
  locked = false;
  await library.sync(true);
  tell();
  return synced();
};
const google = (f: () => Promise<string>) => f().catch(fail);
/** Your own Google OAuth client: Google Cloud's JSON, pasted or picked. True once saved. */
const saveClient = (text: string | null) => {
  if (!text) return false;
  setGoogleClient(parseGoogleClient(text));
  toast("Google client saved: your other devices get it on their next sync");
  return true;
};

/**
 * Settings › Storage: this device, all your devices (encrypted sync), your Google account, or a folder. One place at a time.
 * With `only` (the welcome's pair step) it is just the "All your devices" panel.
 */
export const storage: Sys = {
  get app() {
    const now = inUse(), c = library.syncConfig(), d = dav();
    const relay = c && c.relay !== "google" ? c.relay : usual(); // "google": Your Google account's own panel
    return seeded(app, {
      pick: now.mode, relay, code: c?.code ?? library.vaultCode(),
      routes: library.routes().join(", "), addrs: library.peers.manual().join(", "),
      dav: d && !d.connector ? d.url.replace("://", `://${d.user ? `${d.user}:${d.pass}@` : ""}`) : "",
      more: drimeOn() || !!d, rmore: relay !== usual(), gmore: !!myGoogleClient(),
      fstate: when(library.folderAt(), "Not connected"), rstate: when(library.syncedAt(), "Not set up"),
      gstate: onGoogle() ? when(library.syncedAt(), "") : "",
    });
  },
  reset: () => void (locked = false),
  warm: async () => {
    radios = !!(await radio());
    if (web) await keepStorage().then(storageState).then((x) => void (kept.text = `${x.persistent ? "Kept: the browser won't delete it when space runs low." : "Not guaranteed: the browser may delete it when space runs low or after a long time away."}${x.used != null ? ` ${mb(x.used)} used${x.quota ? ` of ${mb(x.quota)}` : ""}.` : ""}`));
  },
  state: (p) => {
    const name = folderName(), drive = driveOn(), drime = drimeOn(), id = googleClientId(), mine = myGoogleClient(), on = onGoogle();
    return {
      whole: one(!p?.only), only: one(p?.only),
      inUse: inUse().text, kept: kept.text,
      folderSub: web ? "Plain files: a folder, Google Drive or WebDAV." : "Plain files: Files, Google Drive, Drime or WebDAV.",
      choose: name && !drive && !drime ? "Change folder" : "Choose folder",
      folder: name ? [{ name, forget: drive ? "Disconnect Google Drive" : drime ? "Disconnect Drime" : "Forget the folder" }] : [],
      drive: { label: drive ? "Google Drive connected" : "Connect Google Drive", ready: web && !!id && !drive },
      driveNote: one(!drive, { text: !web ? "Google Drive sign-in works on the web for now." : !id ? "Google Drive needs your Google client: add it under Your Google account." : "A folder named Utopia: Utopia sees only its own files." }),
      drime: one(!drime && !web),
      drimeNote: one(drime || web, { text: drime ? "Drime connected. Utopia keeps its files in a folder named Utopia in your Drime." : "Drime works in the phone app: Drime lets browsers reach it only from its own site." }),
      radios: one(radios, { near: library.nearbyOn() }), unpaired: one(radios && !library.syncConfig()),
      hasClient: !!id, noClient: one(!id), withClient: one(id),
      mine: one(mine, { sub: mine && `${mine.client_id.slice(0, 12)}… · ${mine.type}` }), notMine: one(!mine, { hint: web ? "Your Google web client JSON (Google Cloud › Credentials › Download JSON)" : `Your Google iOS client id (bundle id ${BRAND.id}), or its JSON` }),
      signedOut: one(!on && !locked), locked: one(!on && locked), web: one(web),
      signedIn: one(on, { sub: `${on ? library.vaultCode() : ""} · Write it down: if you lose every device, it opens your data on a new one`, pair: on ? `utopia-sync:${JSON.stringify({ relay: "google", code: library.vaultCode() })}` : "" }),
    };
  },
  ops: {
    device: async () => (library.setSync(null), void (await command("storage_local"))),
    pickFolder: () => into(() => pickFolder().then(() => (forgetDrive(), forgetDrime()))),
    drive: () => signIn(() => connectDrive(googleClientId()).then(() => forgetDrime())),
    drime: (a) => signIn(() => connectDrime(String(a.token ?? "")).then(() => (forgetDrive(), setSecret("dav", "")))),
    dav: (a) => {
      const text = s(a.url);
      try {
        const u = new URL(text), user = decodeURIComponent(u.username), pass = decodeURIComponent(u.password);
        u.username = u.password = "";
        setSecret("dav", JSON.stringify({ url: u.href, user, pass }));
      } catch {
        setSecret("dav", "");
        return text ? "✗ That isn't a web address" : "Not connected";
      }
      forgetDrive();
      forgetDrime();
      return folderNow();
    },
    /** Any HTTP storage: a connector's JSON (S3, WebDAV, your own server: docs/guide/storage.md) and the account's key ("user:secret" for AWS). */
    connector: (a) => {
      let c: Connector;
      try { c = JSON.parse(s(a.json)); } catch { return "✗ That isn't JSON"; }
      const bad = connectorProblems(c)[0] ?? (c.base === "ask" ? "write the storage's address in base" : !["list", "get", "put"].every((o) => c.ops[o]) ? "it needs list, get and put ops" : "");
      if (bad) return `✗ ${bad}`;
      const k = s(a.key), i = k.indexOf(":"), split = c.auth.type === "basic" && i > 0;
      setSecret("dav", JSON.stringify({ url: c.base, user: split ? k.slice(0, i) : "", pass: split ? k.slice(i + 1) : k, connector: c } satisfies DavSecret));
      forgetDrive();
      forgetDrime();
      return folderNow();
    },
    /** The order sync tries its routes, and the addresses of your devices to try ("host:port", a Tailscale name works). Empty: the default order. */
    routes: (a) => {
      library.setRoutes(s(a.routes));
      library.peers.setManual(s(a.addrs).split(/[\s,]+/).filter(Boolean));
      return `✓ Sync tries: ${library.routes().join(" → ")}`;
    },
    folderSync: folderNow,
    forget: () => forgetFolder().then(() => "Not connected"),
    newCode: () => newCode(),
    /** One place at a time: the relay in, a folder out. Empty fields turn sync off. */
    relaySync: async (a) => {
      const relay = s(a.relay), code = s(a.code);
      if (!relay || !code) return (await command("sync_off"), "Sync off");
      library.setSync({ relay, code });
      void startNearby(); // its tag comes from the code
      forgetDrive();
      void forgetFolder();
      try {
        await library.sync();
        tell();
        return synced();
      } catch (e) {
        return fail(e);
      }
    },
    pair: (a) => `utopia-sync:${JSON.stringify({ relay: s(a.relay), code: s(a.code) })}`,
    nearby: async (a) => void (await command("nearby", { on: !!a.on })),
    /** A new device waits for one of yours; the code it gets goes back into the field. */
    pairNearby: async (a) => {
      const r = await command("pair_device"), ok = r.ok && !!library.syncConfig();
      if (ok) tell();
      return { code: library.syncConfig()?.code ?? s(a.code), text: !r.ok ? `✗ ${r.text}` : ok ? `✓ ${r.text}` : r.text };
    },
    scan: () => router.push("/scan"),
    join: (a) => library.join(String(a.link ?? "")).then((c) => (tell(), router.push({ pathname: "/app/[id]", params: { id: c.app } }), ""), fail), // a failure shows by Sync now, as before
    signIn: () => google(async () => (await signInGoogle(googleClientId()), useCode(library.vaultCode()))),
    unlock: () => google(async () => { const c = await unlockWithPasskey(); return c ? useCode(c) : "No passkey answered: type the sync code from your other device."; }),
    useCode: (a) => google(() => useCode(s(a.code))),
    googleSync: () => google(() => useCode(library.vaultCode())),
    passkey: () => google(async () => ((await lockWithPasskey(library.vaultCode())) ? "✓ Your passkey unlocks your data on your other devices now" : "This browser or passkey can't do that (no PRF): your sync code still works everywhere.")),
    signOut: async () => { const r = await command("sign_out_google"); return r.ok ? "Signed out. Your data stays in your Google account and on this device." : `✗ ${r.text}`; },
    client: (a) => saveClient(s(a.text)),
    clientFile: () => pickText().then(saveClient),
    clientDrop: () => setGoogleClient(null),
  },
};
