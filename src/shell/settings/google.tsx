import { BRAND } from "../../brand";
import { router } from "expo-router";
import { useState } from "react";
import { Platform, View } from "react-native";
import { Btn, Field, Muted, QRSheet, Row } from "../../renderer/ui";
import { library, pickText } from "../../utopia/device";
import { forgetDrive, googleClientId, googleOn, myGoogleClient, parseGoogleClient, setGoogleClient, signInGoogle, signOutGoogle } from "../../utopia/drive";
import { googleKeys, googleOpens, lockWithPasskey, unlockWithPasskey } from "../../utopia/google";
import { forgetFolder } from "../../utopia/store";
import { webPasskeySupported } from "../../utopia/webPasskey";
import { More } from "./more";

/** Storage › Your Google account: one sign-in, then every device signed in to it shares one encrypted copy in your Drive. */
export function GooglePanel({ changed, onChange, say }: { changed: () => void; onChange: () => void; say: (m: string) => void }) {
  const [, bump] = useState(0);
  const on = library.syncConfig()?.relay === "google" && googleOn(), client = googleClientId(), web = Platform.OS === "web";
  const [state, setState] = useState(on ? `Last synced ${new Date(library.syncedAt()).toLocaleString()}` : "");
  const [locked, setLocked] = useState(false), [code, setCode] = useState(""), [pair, setPair] = useState("");
  const run = (f: () => Promise<string>) => void f().then(setState, (e: Error) => setState(`✗ ${e.message}`)).finally(onChange);
  /** Sync under `c` if it opens what's in your Google account; otherwise this device needs the code your others use. */
  const use = async (c: string) => {
    if (!(await googleOpens(c))) {
      setLocked(true);
      const keys = web && (await webPasskeySupported()) ? await googleKeys() : [];
      return keys.length ? "Your other devices' data is here: unlock it with your passkey, or type their sync code." : "Your other devices' data is here: type their sync code, or scan it (Pair on the other device).";
    }
    library.setSync({ relay: "google", code: c });
    forgetDrive(); // one place at a time: a folder steps aside
    void forgetFolder();
    setLocked(false);
    setState("Syncing…");
    await library.sync(true);
    changed();
    return `✓ Synced ${library.ids().length} apps · ${new Date().toLocaleTimeString()}`;
  };
  const signIn = () => run(async () => (await signInGoogle(client), use(library.vaultCode())));
  const unlock = () => run(async () => { const c = await unlockWithPasskey(); return c ? use(c) : "No passkey answered: type the sync code from your other device."; });
  const lock = () => run(async () => ((await lockWithPasskey(library.vaultCode())) ? "✓ Your passkey unlocks your data on your other devices now" : "This browser or passkey can't do that (no PRF): your sync code still works everywhere."));
  const signOut = () => run(async () => (await signOutGoogle(), library.setSync(null), "Signed out. Your data stays in your Google account and on this device."));
  return (
    <>
      <QRSheet title="Scan on your other device to sync" text={pair} onClose={() => setPair("")} />
      <Muted>Sign in on each device. Google holds only ciphertext.</Muted>
      {/* no Google client in this build: yours goes here first; with one, it stays under More to change or remove */}
      {!client ? <GoogleClientRow say={say} redraw={() => bump((x) => x + 1)} /> : null}
      {!on ? (
        locked ? (
          <>
            <Row>
              {web ? <Btn icon="key" label="Unlock with passkey" kind="primary" onPress={unlock} /> : null}
              <Btn icon="qr-code-scanner" label="Scan to pair" kind="ghost" onPress={() => router.push("/scan")} />
            </Row>
            <Row>
              <Field style={{ flex: 1 }} value={code} onChangeText={setCode} autoCapitalize="none" placeholder="Sync code from your other device" accessibilityLabel="Sync code" />
              <Btn label="Use" kind="ghost" disabled={!code.trim()} onPress={() => run(() => use(code.trim()))} />
            </Row>
          </>
        ) : (
          <Row><Btn icon="login" label="Sign in with Google" kind="primary" disabled={!client} onPress={signIn} /></Row>
        )
      ) : (
        <>
          <Row>
            <Btn label="Sync now" kind="primary" onPress={() => run(() => use(library.vaultCode()))} />
            <Btn icon="qr-code-2" label="Pair" kind="ghost" onPress={() => setPair(`utopia-sync:${JSON.stringify({ relay: "google", code: library.vaultCode() })}`)} />
            {web ? <Btn icon="key" label="Add a passkey" kind="ghost" onPress={lock} /> : null}
            <Btn icon="logout" label="Sign out" kind="ghost" onPress={signOut} />
          </Row>
        </>
      )}
      <View><Muted>{state}</Muted></View>
      {client ? <More open={!!myGoogleClient()}><GoogleClientRow say={say} redraw={() => bump((x) => x + 1)} /></More> : null}
    </>
  );
}

/** Your own Google OAuth client: Google Cloud's JSON, pasted or picked. Sign-in, the Drive folder and apps' Google connectors use it; it travels to your other devices with your secrets. */
function GoogleClientRow({ say, redraw }: { say: (m: string) => void; redraw: () => void }) {
  const [text, setText] = useState(""), mine = myGoogleClient();
  const use = (t: string | null) => {
    if (!t) return;
    try {
      setGoogleClient(parseGoogleClient(t));
      setText("");
      say("Google client saved: your other devices get it on their next sync");
      redraw();
    } catch (e) {
      say((e as Error).message);
    }
  };
  return mine ? (
    <Row title="Your Google client" sub={`${mine.client_id.slice(0, 12)}… · ${mine.type}`} right={<Btn icon="delete" a11y="Remove your Google client" kind="ghost" onPress={() => (setGoogleClient(null), redraw())} />} />
  ) : (
    <Row>
      <Field style={{ flex: 1 }} value={text} onChangeText={setText} autoCapitalize="none" autoCorrect={false} multiline placeholder={Platform.OS === "web" ? "Your Google web client JSON (Google Cloud › Credentials › Download JSON)" : `Your Google iOS client id (bundle id ${BRAND.id}), or its JSON`} accessibilityLabel="Google client JSON" />
      <Btn label="Use" kind="ghost" disabled={!text.trim()} onPress={() => use(text)} />
      <Btn icon="upload-file" a11y="Pick the Google client JSON file" kind="ghost" onPress={() => void pickText().then(use).catch((e: Error) => say(e.message))} />
    </Row>
  );
}
