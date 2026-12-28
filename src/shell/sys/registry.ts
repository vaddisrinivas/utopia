// The registry of system apps (ADR 0076: the component that runs one is in renderer/shellHost.tsx).
// System apps (apps/system/*.utopia.json): the shell's own screens as A2UI packages, run like any app. Each reads Utopia
// at /$sys (read-only, rebuilt after every op) and changes it with {"native": "sys.<id>.<op>"}; only these packages get
// that host. A section's module (./<id>.ts) holds its state and ops; other natives go to the device as Utopia's own.
import { useEffect, useState, useSyncExternalStore } from "react";
import { system as onRegistry } from "../capabilities";
import { publish } from "./publish";
import { share } from "./share";
import { open } from "./open";
import { oauth } from "./oauth";
import { run } from "./run";
import { voiceApp } from "./voice";
import { docs } from "./docs";
import { chat } from "./chat";
import { create } from "./create";
import { intro } from "./intro";
import { scan } from "./scan";
import { type Sys, lazyApp } from "./kit";
import "./nav";
import "./shared"; // the capabilities many system apps share
import { lock } from "./lock";
import { discover } from "./discover";
import { inbox } from "./inbox";
import { history } from "./history";
import { conflict, conflicts } from "./conflicts";
import { requests } from "./requests";
import { removed } from "./removed";
import { doctor } from "./doctor";
import { flows } from "./flows";
import { find } from "./find";
import { features } from "./features";
import { imports } from "./import";
import { notion } from "./notion";
import { appearance } from "./appearance";
import { accessibility } from "./accessibility";
import { language } from "./language";
import { shortcuts } from "./shortcuts";

import { help } from "./help";
import "./agents";
import { data } from "./data";
import { diagnostics } from "./diagnostics";
import { report } from "./report";
import { sources } from "./sources";
import { ai } from "./ai";
import { connections } from "./connections";
import "./library";
import "./embed";
import { backseat, game, games, live, play } from "./play";
import "../../parts/car"; // announces what only a car needs (ADR 0209)
import { home } from "./home";
import { start } from "./start";
import { widgetnew } from "./widgetnew";
import { consent, locked } from "./consent";
import { solo } from "./solo";
import { privacy } from "./privacy";
import { backup } from "./backup";
import { storage } from "./storage";
import { devices } from "./devices";
import { sync } from "./sync";
import { sections } from "./sections";
import { applist } from "./applist";
import { appsettings } from "./appsettings";
import { appframe } from "./appframe";
import { navbar } from "./navbar";
import { banner } from "./banner";
import { bootstrapApp } from "./bootstrap";
import { keepnote } from "./keepnote";
import { you } from "./you";
import { modesApp } from "./modes";
import { quickApp } from "./quick";
import { workspaces } from "./workspaces";
import { whatsnew } from "./whatsnew";

// The developer screens (design, eval, debug) only in builds made with EXPO_PUBLIC_UTOPIA_DEBUG=1: the flag is inlined at build time, so any other build folds the require away (ADR 0079).
const DEBUG = process.env.EXPO_PUBLIC_UTOPIA_DEBUG === "1";
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a static import would bundle them everywhere
const DEV = (): Record<string, Sys> => { const d: typeof import("./dev") = require("./dev"); return { design: d.design, eval: d.evalScreen, debug: d.debugScreen }; };
export const SYSTEM: Record<string, Sys> = { lock, discover, inbox, history, conflicts, conflict, requests, removed, doctor, flows, find, features, import: imports, notion, appearance, accessibility, language, shortcuts, help, data, diagnostics, report, sources, ai, connections, home, start, consent, locked, solo, privacy, backup, storage, devices, sync, games, backseat, game, live, car: onRegistry("car", lazyApp("car")), play, sections, applist, appsettings, appframe, navbar, publish, share, open, oauth, notfound: onRegistry("notfound", lazyApp("notfound")), run, voice: voiceApp, docs, chat, create, intro, scan, banner, keepnote, you, modes: modesApp, quick: quickApp, bootstrap: bootstrapApp, workspaces, whatsnew, widgetnew, ...(DEBUG ? DEV() : {}) };

/** True once the system app `id` has its package (PERF3: apps/system JSON loads when first opened; later opens are at once, so nothing flashes). A failed load throws to the nearest error boundary. */
const ping = new Set<() => void>(); // a package arrived: every screen waiting for one reads again (a promise-driven setState was dropped on a route still opening)
export function useLoaded(id: string): boolean {
  const sys = SYSTEM[id], [err, fail] = useState<unknown>();
  useEffect(() => void (sys.load && !sys.ready?.() && sys.load().then(() => ping.forEach((f) => f()), fail)), [sys]);
  const ready = useSyncExternalStore((f) => (ping.add(f), () => void ping.delete(f)), () => !sys.load || !!sys.ready?.());
  if (err) throw err;
  return ready;
}
