import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Btn, Field, Muted, QRSheet, Row } from "../../renderer/ui";
import { library } from "../../utopia/device";
import { newCode } from "../../utopia/sync";
import { forgetDrive } from "../../utopia/drive";
import { forgetFolder } from "../../utopia/store";
import { defaultRelay } from "../../utopia/bundle";

/** Storage, Advanced: sync through a relay with one code on every device; pair another device by QR. `changed` redraws Settings after a sync brings apps; `onChange` after what is in use changes. */
export function RelayPanel({ changed, onChange }: { changed: () => void; onChange: () => void }) {
  const [relay, setRelay] = useState(library.syncConfig()?.relay ?? defaultRelay());
  const [code, setCode] = useState(library.syncConfig()?.code ?? "");
  const [pair, setPair] = useState(""), [link, setLink] = useState("");
  const [state, setState] = useState(library.syncedAt() ? `Last synced ${new Date(library.syncedAt()).toLocaleString()}` : "Not set up");
  const syncNow = async () => {
    if (!relay.trim() || !code.trim()) return (library.setSync(null), setState("Sync off"), onChange());
    library.setSync({ relay: relay.trim(), code: code.trim() });
    forgetDrive(); // one place at a time: a folder steps aside
    void forgetFolder();
    setState("Syncing…");
    try {
      await library.sync();
      changed();
      setState(`✓ Synced ${library.ids().length} apps · ${new Date().toLocaleTimeString()}`);
    } catch (e) {
      setState(`✗ ${(e as Error).message}`);
    }
    onChange();
  };
  const join = () => void library.join(link).then((c) => (setLink(""), changed(), router.push({ pathname: "/app/[id]", params: { id: c.app } }))).catch((e: Error) => setState(`✗ ${e.message}`));
  return (
    <>
      <QRSheet title="Scan on your other device to sync" text={pair} onClose={() => setPair("")} />
      <Muted>Your own relay: use the same sync code on each of your devices. Everything is encrypted on the device with that code; the relay only stores ciphertext.</Muted>
      <Field value={relay} onChangeText={setRelay} autoCapitalize="none" placeholder="Relay URL, e.g. http://your-pi:8787" accessibilityLabel="Relay URL" />
      <Row>
        <Field style={{ flex: 1 }} value={code} onChangeText={setCode} autoCapitalize="none" placeholder="Sync code" accessibilityLabel="Sync code" />
        <Btn label="New" kind="ghost" onPress={() => setCode(newCode())} />
      </Row>
      <Row>
        <Btn label="Sync now" kind="primary" onPress={() => void syncNow()} />
        {relay.trim() && code.trim() ? <Btn icon="qr-code-2" label="Pair" kind="ghost" onPress={() => setPair(`utopia-sync:${JSON.stringify({ relay: relay.trim(), code: code.trim() })}`)} /> : <Btn icon="qr-code-scanner" label="Scan to pair" kind="ghost" onPress={() => router.push("/scan")} />}
        <View style={{ flex: 1 }}><Muted>{state}</Muted></View>
      </Row>
      <Row>
        <Field style={{ flex: 1 }} value={link} onChangeText={setLink} autoCapitalize="none" placeholder="A shared app's link (utopia-share:…)" accessibilityLabel="Shared app link" />
        <Btn label="Join" kind="ghost" disabled={!link.trim()} onPress={join} />
      </Row>
    </>
  );
}
