// Our own Expo module for alarms, the document preview, picture labels and decoding a recording (modules/utopia-device), and what the device features share.
import { requireOptionalNativeModule } from "expo-modules-core";
import type { Call } from "./registry";
import { isLocked } from "@utopia/runtime/shut";
import { library } from "@utopia/util/libraryPort";
import { ls, readJson } from "@utopia/util/store";
import { nm } from "@utopia/util/say";
import { workOf } from "@utopia/net/manage";

export type DeviceModule = {
  /** "alarm": rings through silent; "denied": Android's Alarms & reminders switch is off; "none": this system has no such alarm. */
  alarms(): "alarm" | "denied" | "none";
  alarmSet(id: string, at: number, title: string, weekdays: number[]): Promise<void>;
  alarmCancel(id: string): Promise<void>;
  /** Gives an alarm already set another title; missing in a build from before it. */
  alarmName?(id: string, title: string): Promise<void>;
  /** iPhone only: `alarmName` set a second alarm beside the first; this takes the first away, and refuses while the second is missing. */
  alarmNamed?(id: string): Promise<void>;
  /** The ids of the alarms set and not rung yet. */
  alarmIds(): Promise<string[]>;
  preview(uri: string, mime: string | null): Promise<void>;
  /** Android only: a recording as raw 16-bit mono sound, in the cache (delete it after use). */
  decodeAudio?(uri: string): Promise<{ uri: string; sampleRate: number }>;
  /** iPhone and iPad only: what a picture shows. */
  labels?(uri: string): Promise<{ label: string; confidence: number }[]>;
  /** iPhone and iPad only (ADR 0169): replaces Utopia's entries in Spotlight with these (JSON, phoneSearch.ts). */
  searchSet?(json: string): Promise<void>;
  /** The link of the Spotlight result just tapped, once; "searchTap" says there is one. */
  searchTap?(): string | null;
  /** Whether this phone has asked that workspace's group (asked.ts), kept where no backup looks; `wipe` drops all of them and says how many are left. */
  asked?(ws: string): boolean;
  setAsked?(ws: string): void;
  wipe?(): number;
  /** The app switcher shows no picture of Utopia while this is on (iPhone and iPad: an empty page). Below Android 13 screenshots are refused as well, the only way there. */
  recents?(hide: boolean): void;
  addListener?(event: "searchTap", f: () => void): { remove(): void };
};
/** The module, or null on the web and in a build from before it. */
export const driver = { device: (): DeviceModule | null => requireOptionalNativeModule<DeviceModule>("UtopiaDevice") };
let turn: Promise<unknown> = Promise.resolve();
/** Whatever changes alarms, one after the other: an alarm set or cancelled while an older one is given its new title would come back, or be lost. */
export const alarmTurn = <T>(f: () => Promise<T>): Promise<T> => { const r = turn.then(f); turn = r.catch(() => undefined); return r; };
/** A string argument: the op's own string, or the named key of its object. */
export const argText = (c: Pick<Call, "args" | "a">, key: string) => String(typeof c.args === "string" ? c.args : c.a[key] ?? "");
/** An app's kept file ("media:name") as something a native module or fetch can open; anything else as it is. */
export const openable = async (uri: string) => (uri.startsWith("media:") ? (await import("./device")).modelUri(uri) : uri);
/** The words of a locked app, or of one a managed workspace brought, stay out of what the system keeps and shows: its name instead. */
export const shownFor = (app: string) => (isLocked(app) || workOf(app) ? nm(library.get(app), "Utopia") : null);
/** What an app keeps on this device as JSON, by key; a damaged value reads as nothing. */
export const kept = <T>(key: string, none: T): T => readJson(key, none) ?? none;
export const keep = (key: string, v: unknown) => (v === null ? ls().removeItem(key) : ls().setItem(key, JSON.stringify(v)));
