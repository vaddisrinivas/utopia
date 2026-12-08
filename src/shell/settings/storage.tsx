import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { glyph } from "../../renderer/kit";
import { Row, Section } from "../../renderer/ui";
import { theme } from "../../renderer/theme";
import { library } from "../../utopia/device";
import { driveOn, forgetDrive } from "../../utopia/drive";
import { drimeOn } from "../../utopia/drime";
import { forgetFolder } from "../../utopia/store";
import { secret } from "../../utopia/secrets";
import { keepStorage, storageState } from "../../utopia/persist";
import { FolderPanel } from "./folder";
import { RelayPanel } from "./sync";
import type { SectionProps } from ".";
import { t as tr } from "../strings";

type Mode = "device" | "folder" | "relay";
const { color: c } = theme;
const ls = () => globalThis.localStorage;

/** What is in use now and when it last synced, read from what is stored (the mechanisms keep their own state). */
const inUse = (): { mode: Mode; text: string } => {
  const at = (t: number) => (t ? `last synced ${new Date(t).toLocaleString()}` : "not synced yet");
  if (library.syncConfig()) return { mode: "relay", text: `Encrypted relay, ${at(library.syncedAt())}` };
  const dav = JSON.parse(secret("dav") || "null") as { url: string } | null, name = ls().getItem("utopia:folderName");
  if (dav || name) return { mode: "folder", text: `${driveOn() || drimeOn() ? name : `${dav ? "WebDAV" : "Folder"} ${name ?? ""}`.trim()}, ${at(library.folderAt())}` };
  return { mode: "device", text: "This device only, nothing leaves it" };
};

const mb = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(0.1, n / 1e6).toFixed(1)} MB`);
/** Does the browser promise to keep Utopia's data, and how much room it takes. Phones keep it on the device (no estimate there). */
function Kept() {
  const [t, setT] = useState(Platform.OS === "web" ? "" : "On this device. The system keeps it until you delete the app.");
  useEffect(() => {
    if (Platform.OS !== "web") return;
    void keepStorage().then(storageState).then((s) => setT(`${s.persistent ? "Kept: the browser won't delete it when space runs low." : "Not guaranteed: the browser may delete it when space runs low or after a long time away."}${s.used != null ? ` ${mb(s.used)} used${s.quota ? ` of ${mb(s.quota)}` : ""}.` : ""}`));
  }, []);
  return <Row title="Browser storage" sub={t || "Checking…"} accessibilityLabel="Browser storage" />;
}

/** Where your apps and data live: this device, a folder, or (Advanced) the encrypted relay. One choice; the mechanisms are unchanged. */
export function Storage({ changed }: SectionProps) {
  const [, bump] = useState(0), now = inUse();
  const [pick, setPick] = useState<Mode>(now.mode), [adv, setAdv] = useState(now.mode === "relay");
  const redraw = () => bump((n) => n + 1);
  const choose = (m: Mode) => {
    setPick(m);
    if (m !== "device") return;
    library.setSync(null);
    forgetDrive();
    void forgetFolder().then(redraw);
  };
  const opt = (m: Mode, title: string, sub: string) => (
    <Row left={glyph(pick === m ? "radio-button-checked" : "radio-button-unchecked", 22, pick === m ? c.accent : c.muted)} title={title} sub={sub} onPress={() => choose(m)} checked={pick === m} accessibilityLabel={title} />
  );
  return (
    <Section title={tr("storage.title")}>
      <Row title="In use now" sub={now.text} />
      <Kept />
      {opt("device", "This device only", "Nothing is copied anywhere else.")}
      {opt("folder", "A folder", Platform.OS === "web" ? "A system folder, a WebDAV server or Google Drive." : "A folder from Files, a WebDAV server, Google Drive or Drime.")}
      {pick === "folder" ? <FolderPanel onUse={() => library.setSync(null)} onChange={redraw} /> : null}
      <Row title={adv ? "Hide advanced" : "Advanced"} left={glyph(adv ? "expand-less" : "expand-more", 22, c.muted)} onPress={() => setAdv(!adv)} accessibilityLabel="Advanced" />
      {adv ? opt("relay", "Encrypted relay", "Your own relay server and a sync code. Only ciphertext leaves the device.") : null}
      {adv && pick === "relay" ? <RelayPanel changed={changed} onChange={redraw} /> : null}
    </Section>
  );
}
