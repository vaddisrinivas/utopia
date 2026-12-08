import Constants from "expo-constants";
import { useState } from "react";
import { Platform } from "react-native";
import { glyph } from "../../renderer/kit";
import { theme } from "../../renderer/theme";
import { Btn, Field, Muted, Row } from "../../renderer/ui";
import { library } from "../../utopia/device";
import { secret, setSecret } from "../../utopia/secrets";
import { connectDrive, driveOn, forgetDrive } from "../../utopia/drive";
import { connectDrime, drimeOn, forgetDrime } from "../../utopia/drime";
import { forgetFolder, pickFolder } from "../../utopia/store";

/** This platform's Google OAuth client id, app.json `expo.extra.googleClientId`: empty until the owner makes one (README). */
const googleClientId = (): string => (Constants.expoConfig?.extra?.googleClientId as Record<string, string> | undefined)?.[Platform.OS] ?? "";

/** Storage, "A folder": every app and its data as plain files in a system folder that syncs, in Google Drive or Drime itself, or on a WebDAV server. `onUse` runs once a folder is in use (the relay then steps aside), `onChange` after anything that changes what is in use. */
export function FolderPanel({ onUse, onChange }: { onUse: () => void; onChange: () => void }) {
  const [folder, setFolder] = useState(globalThis.localStorage.getItem("utopia:folderName") ?? "");
  const [drive, setDrive] = useState(driveOn);
  const [drime, setDrime] = useState(drimeOn), [token, setToken] = useState("");
  const [state, setState] = useState(library.folderAt() ? `Last synced ${new Date(library.folderAt()).toLocaleString()}` : "Not connected");
  const [dav, setDav] = useState(() => { const d = JSON.parse(secret("dav") || "null"); return d ? d.url.replace("://", `://${d.user ? `${d.user}:${d.pass}@` : ""}`) : ""; });
  const web = Platform.OS === "web", clientId = googleClientId();
  const folderNow = async () => {
    setState("Syncing…");
    try {
      const on = await library.syncFolder(true);
      if (on) onUse();
      setState(on ? `✓ ${library.ids().length} apps in sync · ${new Date().toLocaleTimeString()}` : "Not connected");
    } catch (e) {
      setState(`✗ ${(e as Error).message}`);
    }
    onChange();
  };
  const linkDrime = () => connectDrime(token).then((n) => (forgetDrive(), setSecret("dav", ""), setDrive(false), setDav(""), setToken(""), setDrime(true), setFolder(n), folderNow())).catch(fail);
  const fail = (e: unknown) => (setState(`✗ ${(e as Error).message}`), onChange());
  const saveDav = () => {
    try {
      const u = new URL(dav.trim()), user = decodeURIComponent(u.username), pass = decodeURIComponent(u.password);
      u.username = u.password = "";
      setSecret("dav", JSON.stringify({ url: u.href, user, pass }));
      forgetDrive();
      forgetDrime();
      setDrive(false);
      setDrime(false);
      setFolder(u.host);
      void folderNow();
    } catch {
      setSecret("dav", "");
      setState(dav.trim() ? "✗ That isn't a web address" : "Not connected");
    }
  };
  return (
    <>
      <Muted>Plain files in a folder that syncs: Google Drive, OneDrive, Dropbox, iCloud, or any folder rclone or Syncthing keeps in sync. Your other devices pick the same folder. Apps can also show your photos, videos and music from it.</Muted>
      <Row>
        <Btn icon="folder-open" label={folder && !drive && !drime ? "Change folder" : "Choose folder"} kind="primary" onPress={() => void pickFolder().then((n) => (forgetDrive(), forgetDrime(), setDrive(false), setDrime(false), setFolder(n), folderNow())).catch(fail)} />
        {folder ? <Btn icon="sync" label="Sync" kind="ghost" onPress={() => void folderNow()} /> : null}
        {folder ? <Btn icon="link-off" a11y={drive ? "Disconnect Google Drive" : drime ? "Disconnect Drime" : "Forget the folder"} kind="ghost" onPress={() => void forgetFolder().then(() => (setDrive(false), setDrime(false), setFolder(""), setState("Not connected"), onChange()))} /> : null}
      </Row>
      <Row>{folder ? glyph("folder", 16, theme.color.muted) : null}<Muted>{folder ? `${folder} · ` : ""}{state}</Muted></Row>
      {/* Drive's own API, on the web for now: phone sign-in needs a native module (a rebuild) */}
      <Row>
        <Btn icon="add-to-drive" label={drive ? "Google Drive connected" : "Connect Google Drive"} kind="ghost" disabled={!web || !clientId || drive} onPress={() => void connectDrive(clientId).then((n) => (forgetDrime(), setDrime(false), setDrive(true), setDav(""), setFolder(n), folderNow())).catch(fail)} />
      </Row>
      {drive ? null : !web ? <Muted>Google Drive sign-in works on the web for now.</Muted> : !clientId ? <Muted>Connecting Google Drive needs a Google client id in app.json (see the README).</Muted> : <Muted>Utopia makes one folder named Utopia in your Drive and sees only the files it made there.</Muted>}
      {/* Drime: your own access token, kept on this device like the AI key; checked with Drime before it is kept. Phones only:
          Drime's API answers browsers from its own sites only (CORS), and the Mac app is a browser too */}
      {drime || web ? null : (
        <Row>
          <Field value={token} onChangeText={setToken} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="…or a Drime access token (Account settings → Developers)" accessibilityLabel="Drime access token" onSubmitEditing={() => void linkDrime()} style={{ flex: 1 }} />
          <Btn icon="cloud" label="Connect Drime" kind="ghost" disabled={!token.trim()} onPress={() => void linkDrime()} />
        </Row>
      )}
      {drime ? <Muted>Drime connected. Utopia keeps its files in a folder named Utopia in your Drime.</Muted> : web ? <Muted>Drime works in the phone app: Drime lets browsers reach it only from its own site.</Muted> : null}
      <Field value={dav} onChangeText={setDav} autoCapitalize="none" placeholder="…or a WebDAV address (rclone serve webdav, Nextcloud): https://user:pass@host/Utopia/" accessibilityLabel="WebDAV address" onSubmitEditing={saveDav} />
    </>
  );
}
