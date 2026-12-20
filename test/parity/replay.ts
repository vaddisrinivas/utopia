// Parity recordings (docs/design/parity.md, steps 1 and 2): replay a catalog app's actions headlessly and hash what it saved, showed and sent.
// The same code runs in vitest (Node's V8), in the web build and on phones (Hermes) through the hidden /debug screen: equal hashes, equal behaviour.
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { A2UI_VERSION, ROOT_SCOPE, evaluate, type Json } from "../../src/a2ui";
import { utopiaCatalogSpec, type UtopiaPackage } from "../../packages/runtime/package";
import { AppRuntime } from "../../packages/runtime/runtime";
import { loadTypes } from "../../packages/runtime/typefns";
import { fakeDevice } from "../fakeDevice";
import file from "./recordings.json";
import { v2to1 } from "../../packages/spec/src/v1to2"; // not scripts/lib/catalog: the debug build bundles this file, and that one reads the disk
import allowanceBank from "../../apps/allowance-bank.utopia.json";
import bookNotes from "../../apps/book-notes.utopia.json";
import coldOutreach from "../../apps/cold-outreach.utopia.json";
import deepFocus from "../../apps/deep-focus.utopia.json";
import familyBoard from "../../apps/family-board.utopia.json";
import fantasyPicks from "../../apps/fantasy-picks.utopia.json";
import fuelLog from "../../apps/fuel-log.utopia.json";
import gradebook from "../../apps/gradebook.utopia.json";
import habits from "../../apps/habits.utopia.json";
import hourlyRate from "../../apps/hourly-rate.utopia.json";
import kidBank from "../../apps/kid-bank.utopia.json";
import money from "../../apps/money.utopia.json";
import notes from "../../apps/notes.utopia.json";
import playerStats from "../../apps/player-stats.utopia.json";
import pushupCounter from "../../apps/pushup-counter.utopia.json";
import recyclingLog from "../../apps/recycling-log.utopia.json";
import splitBills from "../../apps/split-bills.utopia.json";
import tapSprint from "../../apps/tap-sprint.utopia.json";
import tipAndSplit from "../../apps/tip-and-split.utopia.json";
import tripPot from "../../apps/trip-pot.utopia.json";
import tripSplit from "../../apps/trip-split.utopia.json";

/** Bundled by name: Metro and vitest both need static imports. A recording of an app not listed here fails its test. */
export const APPS = Object.fromEntries([allowanceBank, bookNotes, coldOutreach, deepFocus, familyBoard, fantasyPicks, fuelLog, gradebook, habits, hourlyRate, kidBank, money, notes, playerStats, pushupCounter, recyclingLog, splitBills, tapSprint, tipAndSplit, tripPot, tripSplit]
  .map((p) => [p.utopia.id, v2to1(p as never) as unknown as UtopiaPackage]));

/** An action by name; an action with the event context a button would send (expressions allowed); or fields typed into the current screen ({path: value}). */
export type Step = string | [string, Record<string, unknown>] | Record<string, unknown>;
/** `hash` is the expected result per time zone, from the Node run (`PARITY_UPDATE=1 npx vitest run test/parity.test.ts`). */
export type Recording = { app: string; steps: Step[]; hash: Record<string, string> };
export const recordings = file as { about: string; at: string; zones: string[]; recordings: Recording[] };

const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])])) : v;
/** JSON with keys in code-unit order at every depth, so key order never changes a hash. */
export const stable = (v: unknown) => JSON.stringify(sorted(v));
export const hash = (v: unknown) => bytesToHex(sha256(utf8ToBytes(stable(v)))).slice(0, 16);

/** A fixed clock and seeded randomness while `run` runs, so new ids, timestamps and draws match on every engine; restored after. */
export async function frozen<T>(at: number, run: () => Promise<T>, seed = 7): Promise<T> {
  const g = globalThis as { Date: DateConstructor; crypto?: Crypto }, RealDate = g.Date, random = Math.random, c = g.crypto;
  const own = c && Object.getOwnPropertyDescriptor(c, "getRandomValues");
  const next = () => { // mulberry32: integer maths only, the same sequence everywhere
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  g.Date = new Proxy(RealDate, { construct: (D, a) => Reflect.construct(D, a.length ? a : [at]), apply: () => new RealDate(at).toString(), get: (D, k) => (k === "now" ? () => at : Reflect.get(D, k)) });
  Math.random = next;
  if (c) Object.defineProperty(c, "getRandomValues", { configurable: true, writable: true, value: <A extends ArrayBufferView>(a: A) => (new Uint8Array(a.buffer, a.byteOffset, a.byteLength).forEach((_, i, b) => (b[i] = Math.floor(next() * 256))), a) });
  try {
    return await run();
  } finally {
    g.Date = RealDate;
    Math.random = random;
    if (c && own) Object.defineProperty(c, "getRandomValues", own);
    else if (c) delete (c as { getRandomValues?: unknown }).getRandomValues; // back to the prototype's
  }
}

/** Run one recording on a fresh copy of its app (no saved data, nothing written anywhere) and hash the result. */
export async function replay(rec: Recording) {
  const pkg = APPS[rec.app];
  if (!pkg) throw new Error(`${rec.app} is not bundled in test/parity/replay.ts`);
  await loadTypes(pkg); // the libraries an app calls (dateIn, moneyAdd...) load on demand when it opens; a headless replay must do the same
  return frozen(Date.parse(recordings.at), async () => {
    const toasts: string[] = [], dev = fakeDevice(pkg.utopia.permissions, pkg.utopia.hosts);
    const rt = new AppRuntime(pkg, undefined, { toast: (m) => toasts.push(m), ask: async () => "AI says hi", native: dev.native });
    for (const s of rec.steps) {
      if (typeof s === "string" || Array.isArray(s)) {
        const [name, raw = {}] = typeof s === "string" ? [s] : s;
        const context = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, evaluate(v, { data: rt.data, scope: ROOT_SCOPE, functions: utopiaCatalogSpec.functions })]));
        await rt.onAction({ version: A2UI_VERSION, action: { name, surfaceId: rt.current, sourceComponentId: "replay", timestamp: new Date().toISOString(), context } });
      } else for (const [path, value] of Object.entries(s)) rt.processor.process({ version: A2UI_VERSION, updateDataModel: { surfaceId: rt.current, path, value: value as Json } });
    }
    const { $apps: _, ...data } = rt.data;
    const out = { screen: rt.current, data, toasts, sent: dev.calls, failures: rt.failures, errors: rt.errors.map((e) => e.message) };
    return { hash: hash(out), out };
  });
}

/** The engine's own settings, shown beside the hashes: a different zone or locale is not a parity failure. */
export const here = () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone, canon = (z: string) => new Intl.DateTimeFormat("en-US", { timeZone: z }).resolvedOptions().timeZone;
  // engines name some zones differently (ICU says Asia/Calcutta for Asia/Kolkata): match through the engine's own spelling
  return { zone, recorded: recordings.zones.find((z) => canon(z) === zone), locale: Intl.NumberFormat().resolvedOptions().locale };
};
