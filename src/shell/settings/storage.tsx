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
import { GooglePanel } from "./google";
import { RelayPanel } from "./sync";
import type { SectionProps } from ".";
import { t as tr } from "../strings";

type Mode = "device" | "folder" | "relay" | "google";
const { color: c } = theme;
const ls = () => globalThis.localStorage;

/** What is in use now and when it last synced, read from what is stored (the mechanisms keep their own state). */
const inUse = (): { mode: Mode; text: string } => {
  const at = (t: number) => (t ? `last synced ${new Date(t).toLocaleString()}` : "not synced yet");
  if (library.syncConfig()?.relay === "google") return { mode: "google", text: `Your Google account, ${at(library.syncedAt())}` };
  if (library.syncConfig()) return { mode: "relay", text: `All your devices, ${at(library.syncedAt())}` };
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

/** Where your apps and data live: this device, your devices (encrypted sync), or a folder. One choice; the mechanisms are unchanged. */
export function Storage({ changed, say }: SectionProps) {
  const [, bump] = useState(0), now = inUse();
  const [pick, setPick] = useState<Mode>(now.mode);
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
      {opt("device", "This device only", "Nothing is copied anywhere else.")}
      {pick === "device" ? <Kept /> : null}
      {opt("relay", "All your devices", "End-to-end encrypted. No account needed.")}
      {pick === "relay" ? <RelayPanel changed={changed} onChange={redraw} /> : null}
      {opt("google", "Your Google account", "Encrypted in your own Google Drive.")}
      {pick === "google" ? <GooglePanel changed={changed} onChange={redraw} say={say} /> : null}
      {opt("folder", "A folder", Platform.OS === "web" ? "Plain files: a folder, Google Drive or WebDAV." : "Plain files: Files, Google Drive, Drime or WebDAV.")}
      {pick === "folder" ? <FolderPanel onUse={() => library.setSync(null)} onChange={redraw} /> : null}
    </Section>
  );
}
