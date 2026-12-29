import { copyText } from "@utopia/native/copyText";
import { Platform } from "react-native";
import { openOut } from "@utopia/util/openOut";
import expo from "../../../app.json";
import { toast } from "@utopia/core/ui";
import { crashes } from "@utopia/device/crash";
import { build, events } from "@utopia/net/log";
import { inWords } from "@utopia/util/say";
import { BRAND, repoUrl } from "@utopia/util/brand";
import { deviceClass } from "../bootstrap";
import { ops, provide, system } from "../capabilities";
import map from "../settings/map.json";
import { w } from "../strings/localize";
import { one, lazyApp } from "./kit";
import KNOWN from "./report-known.json";
const app = lazyApp("report"), WEEK = 7 * 86_400_000, LONGEST = 6000; // an address a browser and GitHub both still take
let from: string | undefined; // the link's ?from=, told by `reset` just before the page takes its starting data

const phrase = (msg: unknown) => KNOWN.messages.find((m) => String(msg).toLowerCase().includes(m.toLowerCase())) ?? "its message is left out";
const place = (f: unknown) => { const [, file, at] = /([^\s(]+):(\d{1,6}:\d{1,8})\)$/.exec(String(f)) ?? []; return at ? [`  at ${KNOWN.files.includes(file) ? file : "web code"}:${at}`] : []; }; // never the function's name: it can be made from data
const running = (ua = globalThis.navigator?.userAgent ?? "") => {
  const has = (l: string[][]) => l.find(([k]) => ua.includes(k)) ?? [], [key, browser] = has(KNOWN.browsers);
  return Platform.OS !== "web" ? `${Platform.OS} ${/^[\d.]+/.exec(String(Platform.Version))?.[0] ?? ""}` : ["web", has(KNOWN.systems)[1], browser && `${browser} ${parseInt(ua.split(key)[1]) || ""}`].filter(Boolean).join(", ");
};
/** The facts a report starts with. Each is built from what is known to be safe (report-known.json, Settings' own list of screens, numbers): nothing is copied out of a log, so nothing has to be taken out of it. */
export function facts(from = "", now = Date.now()): string[] {
  const screen = from === "app" ? "an app" : from === "doctor" ? "Why it was refused" : map.sections.find((s) => s.id === from)?.title, id = build(), late = (at: number) => now - at < WEEK;
  return [
    `${BRAND.name} ${expo.expo.version}${/^[\w.-]{1,40}$/.test(id) ? `, build ${id}` : ""}`, `Device: ${deviceClass()}, ${running()}`, ...(screen ? [`Screen: ${screen}`] : []),
    ...crashes().filter((c) => late(c.last)).slice(0, 3).flatMap((c) => [`${KNOWN.names.includes(c.name) ? c.name : "Error"}: ${phrase(c.msg)}`, ...[c.stack].flat().slice(0, 5).flatMap(place)]),
    ...new Set(events().filter((e) => late(e.at) && KNOWN.kinds.includes(e.kind)).slice(0, 5).map((e) => `Failed (${e.kind}, in ${e.app ? "an app" : BRAND.name}): ${phrase(e.msg)}`)),
  ];
}
/** All that goes: the words and the ticked lines of the page that asks. Each page holds its own, in memory only, so another one can't tick a line again. */
const whole = (a: { words?: unknown; lines?: unknown }) => [String(a.words ?? "").trim(), (a.lines as { line: string; on: boolean }[]).filter((l) => l.on === true).map((l) => l.line).join("\n")].filter(Boolean).join("\n\n");

/** Settings › Report a problem: what a person writes and the facts they leave ticked, to copy, share or put on the project's public page themselves. Utopia sends nothing. */
provide("report", "Whether this device has a share sheet", () => ({ share: one(Platform.OS !== "web" || globalThis.navigator?.share) }), { reset: (p) => void (from = p?.from) });
ops("report", {
  copy: ["Copy the report's text", "lines:array words?:string", (a) => copyText(whole(a), w("Copied"))],
  share: ["Hand the report's text to the system's share sheet", "lines:array words?:string", async (a) => (await import("@utopia/device/device")).native("share", whole(a), "utopia")],
  page: ["Open the project's public issue page with the report's text filled in; the person submits it there", "lines:array words?:string", async (a) => {
    const text = whole(a), to = (o: Record<string, string>) => repoUrl(`/issues/new?${new URLSearchParams({ title: "Problem report", ...o }).toString().replace(/\+/g, "%20")}`), full = to({ body: text }), url = full.length > LONGEST ? to({}) : full;
    if (url !== full) await copyText(text, w("Too long to fill in: the text is copied, so paste it on the page.")).catch((e: unknown) => toast(inWords(e))); // the page opens all the same
    if (Platform.OS === "web") window.open(url, "_blank", "noopener,noreferrer"); else await openOut(url); // Linking leaves the referrer in
  }],
});
export const report = system("report", app, () => ({ words: "", lines: facts(from).map((line) => ({ line, on: true })) }));
