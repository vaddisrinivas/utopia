// The importers of the other apps' own files, as formats for the registry in formats.ts (so `readFile` and Settings › Import find them): Anki, Evernote, Garmin/Strava TCX, Things 3, TickTick. Read only.
import { unb64 } from "@utopia/blocks/base64";
import type { Format } from "@utopia/runtime/formats/formats";
import { parseApkg } from "./apkg";
import { parseEnex } from "./enex";
import { parseTcx } from "./tcx";
import { parseThings } from "./things";
import { parseTickTick } from "./ticktick";

const text = (d: string | Uint8Array) => (typeof d === "string" ? d : new TextDecoder().decode(d));

export const MORE: Format[] = [
  { id: "apkg", label: "Anki (.apkg)", ext: "apkg", mime: "application/apkg", binary: true, read: (d) => parseApkg(typeof d === "string" ? unb64(d) : d) },
  { id: "enex", label: "Evernote (.enex)", ext: "enex", mime: "application/enex+xml", read: (d) => parseEnex(text(d)) },
  { id: "tcx", label: "Garmin / Strava (.tcx)", ext: "tcx", mime: "application/vnd.garmin.tcx+xml", read: (d) => parseTcx(text(d)) },
  { id: "things", label: "Things 3", ext: "json", mime: "application/json", read: (d) => parseThings(text(d)) },
  { id: "ticktick", label: "TickTick", ext: "csv", mime: "text/csv", read: (d) => parseTickTick(text(d)) },
];
