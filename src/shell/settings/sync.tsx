import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Btn, Field, Muted, QRSheet, Row } from "../../renderer/ui";
import { library } from "../../utopia/device";
import { newCode } from "../../utopia/sync";
import { forgetDrive } from "../../utopia/drive";
import { forgetFolder } from "../../utopia/store";
import { defaultRelay } from "../../utopia/bundle";
import { More } from "./more";

/** Storage › All your devices: sync through a relay with one code on every device; pair another device by QR. `changed` redraws Settings after a sync brings apps; `onChange` after what is in use changes. */
export function RelayPanel({ changed, onChange }: { changed: () => void; onChange: () => void }) {
  const was = library.syncConfig()?.relay, [relay, setRelay] = useState(was && was !== "google" ? was : defaultRelay() || "nostr"); // "google": Your Google account's own panel
  const [code, setCode] = useState(library.syncConfig()?.code ?? library.vaultCode());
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
      <Muted>Tap Pair here, then scan it on your other device, or type the same code.</Muted>
      <Row>
        <Field style={{ flex: 1 }} value={code} onChangeText={setCode} selectTextOnFocus autoCapitalize="none" placeholder="Sync code" accessibilityLabel="Sync code" />
        <Btn label="New" kind="ghost" onPress={() => setCode(newCode())} />
      </Row>
      <Row>
        <Btn label="Sync now" kind="primary" onPress={() => void syncNow()} />
        {relay.trim() && code.trim() ? <Btn icon="qr-code-2" label="Pair" kind="ghost" onPress={() => setPair(`utopia-sync:${JSON.stringify({ relay: relay.trim(), code: code.trim() })}`)} /> : <Btn icon="qr-code-scanner" label="Scan to pair" kind="ghost" onPress={() => router.push("/scan")} />}
        <View style={{ flex: 1 }}><Muted>{state}</Muted></View>
      </Row>
      {/* the relay ("nostr": public Nostr relays, no server) and joining someone's shared app: rare, so under More */}
      <More open={relay !== (defaultRelay() || "nostr")}>
        <Field value={relay} onChangeText={setRelay} autoCapitalize="none" placeholder="nostr, or your relay, e.g. http://your-pi:8787" accessibilityLabel="Relay URL" />
        <Row>
          <Field style={{ flex: 1 }} value={link} onChangeText={setLink} autoCapitalize="none" placeholder="A shared app's link (utopia-share:…)" accessibilityLabel="Shared app link" />
          <Btn label="Join" kind="ghost" disabled={!link.trim()} onPress={join} />
        </Row>
      </More>
    </>
  );
}
