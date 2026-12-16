// The frozen bootstrap (ADR 0076): every device class boots bootstrap/<device>.utopia.json, a start screen that always works. bootstrap/manifest.json holds each file's sha256
// (scripts/bootstrap-sign.mts writes it); a file whose hash doesn't match is refused, reported, and the next one in line boots: the device's own, then the phone's.
// Pure (no React, no platform): src/shell/bootstrap.ts holds the files and the device detection.
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { canon } from "../sync/sign";

export const DEVICES = ["phone", "tablet", "desktop", "watch", "tv", "car"] as const;
export type Device = (typeof DEVICES)[number];
/** What bootstrap/manifest.json says: the format, each file's hash by device, and (from F2) the release key's signature over `files`. */
export type Manifest = { version: 1; files: Partial<Record<Device, { sha256: string }>>; signature?: { key: string; sig: string } };
export type Boot = { device: Device; app: object };

/** A bootstrap file's hash: sha256 of its canonical JSON (key order and spacing don't matter, content does). */
export const hashOf = (file: unknown): string => bytesToHex(sha256(utf8ToBytes(canon(file))));

/** F2 HOOK: the release key signs the manifest, and this checks it (ADR 0076: "signed with the release key"). Until the release key is wired in, only the hashes are checked. */
export const checkSignature: { verify: (m: Manifest) => boolean } = { verify: () => true };

/** Which device class to boot: the platform's own (a TV, a car's screen), else by the window. `watch` is only ever asked for by the watch's own runtime (ADR 0074). */
export const deviceOf = (o: { tv?: boolean; car?: boolean; watch?: boolean; desktop?: boolean; width: number; medium: number; expanded: number }): Device =>
  o.watch ? "watch" : o.tv ? "tv" : o.car ? "car" : o.desktop && o.width >= o.medium ? "desktop" : o.width >= o.expanded ? "tablet" : "phone";

/** The bootstrap to run: this device's if it matches the manifest, else the phone's; every refusal is told to `report`. A manifest that is itself refused leaves no bootstrap (the release gate catches that, never a device). */
export function boot(device: Device, files: Partial<Record<Device, object>>, manifest: Manifest, report: (why: string) => void = () => undefined): Boot | null {
  if (manifest?.version !== 1 || !checkSignature.verify(manifest)) return report("bootstrap manifest refused"), null;
  for (const d of device === "phone" ? ["phone" as const] : [device, "phone" as const]) {
    const f = files[d], want = manifest.files?.[d]?.sha256;
    if (!f) report(`bootstrap ${d}: file missing`);
    else if (!want || hashOf(f) !== want) report(`bootstrap ${d}: hash does not match the manifest, not used`);
    else return { device: d, app: f };
  }
  return null;
}
