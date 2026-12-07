import { Stack, router } from "expo-router";
import { useState } from "react";
import { Platform, ScrollView, Text, View } from "react-native";
import { theme } from "../renderer/theme";
import { Btn, Field, H, Icon, Muted, page, QRSheet, useToast } from "../renderer/ui";
import { ask, client, defaultModel, provider } from "../utopia/ai";
import { library, native } from "../utopia/device";
import { forgetFolder, pickFolder } from "../utopia/store";
import { newCode } from "../utopia/sync";
import { HOMES, homeStyle, type HomeStyle } from "../utopia/home";
import { hasCode, lockTo, lockedApp, showAll } from "../utopia/lock";

const c = theme.color;
const inAnHour = () => new Date(Date.now() + 36e5).toISOString();
/** Every phone capability apps can use, each with a live test. */
const FEATURES: [kind: string, label: string, args?: () => unknown][] = [
  ["pickImage", "📷 Camera & photos", () => ({ camera: true })],
  ["scan", "🔳 QR / barcode scan"],
  ["dictate", "🎙 Dictation (speech → text)"],
  ["record", "⏺ Voice note (tap again to stop)"],
  ["location", "📍 GPS location"],
  ["heading", "🧭 Compass"],
  ["steps", "👣 Steps today"],
  ["battery", "🔋 Battery"],
  ["notify", "🔔 Notification in 5 s", () => ({ title: "Utopia", body: "Notifications work", inSeconds: 5 })],
  ["addEvent", "📅 Calendar event", () => ({ title: "Utopia test", at: inAnHour(), minutes: 15 })],
  ["pickContact", "👤 Contacts"],
  ["unlock", "🔐 Face ID / fingerprint", () => ({ reason: "Test unlock" })],
  ["pickFile", "📄 Files"],
  ["share", "📤 Share sheet", () => "Shared from Utopia"],
  ["clipboard", "📋 Copy", () => "Copied by Utopia"],
  ["speak", "🔊 Speak", () => "Hello from Utopia"],
  ["haptic", "📳 Haptics"],
  ["openUrl", "🗺 Open maps", () => "https://maps.google.com/?q=47.6062,-122.3321"],
  ["call", "📞 Phone call", () => "+15550100"],
  ["sms", "💬 Text message", () => ({ phone: "+15550100", text: "Hi from Utopia" })],
  ["email", "✉️ Email", () => ({ subject: "Utopia", text: "Email works" })],
  ["pickVideo", "🎬 Video", () => ({ camera: true, seconds: 10 })],
  ["motion", "🫨 Shake within 5 s", () => ({ shake: 5 })],
  ["pressure", "🌡 Pressure & altitude"],
  ["events", "🗓 Next 7 days in your calendar", () => ({ days: 7 })],
  ["address", "🏠 Address from GPS"],
  ["nfc", "📶 NFC tag"],
  ["print", "🖨 Print", () => ({ title: "Utopia", text: "**Printing** works.\n\n- from any app\n- markdown in, paper out" })],
  ["pdf", "📑 PDF", () => ({ title: "Utopia", text: "A *PDF* made on this device." })],
  ["awake", "☀️ Keep screen on"],
  ["brightness", "🔆 Brightness to 80%", () => 80],
  ["badge", "🔴 App badge 3", () => 3],
  ["paste", "📋 Paste"],
  ["device", "📱 This device"],
  ["network", "🌐 Network"],
  ["locale", "🌍 Language & region"],
  ["navigate", "🧭 Directions", () => ({ to: "Space Needle, Seattle" })],
  ["settings", "⚙️ Open system settings"],
];
const show = (v: unknown) => (v === undefined ? "done" : typeof v === "string" ? (v.length > 60 ? `${v.slice(0, 60)}…` : v) : JSON.stringify(v));

const Card = ({ children }: { children: React.ReactNode }) => (
  <View style={{ backgroundColor: c.surface, borderRadius: 18, padding: 14, gap: 12, borderWidth: 1, borderColor: c.border }}>{children}</View>
);
const Row = ({ children }: { children: React.ReactNode }) => <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>{children}</View>;

const PIN_TIP = {
  android: "Android then pins the screen too, so the phone stays in Utopia. In Android Settings › Security › App pinning, turn on locking the phone before unpinning so nobody can unpin it by holding Back and Overview.",
  ios: "For a full lock on iPhone, also turn on Guided Access (Settings › Accessibility › Guided Access) and triple-click the side button in Utopia.",
  web: "It can't stop someone closing the window.",
};

/** One app only: Utopia opens straight into it and shows nothing else, until you change it here. */
function LockCard({ say }: { say: (m: string) => void }) {
  const now = lockedApp(), [find, setFind] = useState(""), [pick, setPick] = useState(now ?? ""), [pin, setPin] = useState("");
  const all = library.all(), chosen = all.find((a) => a.utopia.id === pick), current = all.find((a) => a.utopia.id === now);
  const shown = all.filter((a) => a.name.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 8);
  const lock = () => {
    try {
      lockTo(pick, pin);
      router.replace(`/app/${pick}`);
    } catch (e) {
      say((e as Error).message);
    }
  };
  return (
    <Card>
      <Muted>Utopia opens straight into one app and hides the rest: good for kids, a kitchen timer, sleep sounds or a shared tablet. To change it, come back here from the gear in that app.</Muted>
      {current && (
        <Row>
          <View style={{ flex: 1 }}><Text style={{ color: c.text, fontSize: 16 }}>Showing only {current.utopia.icon} {current.name}{hasCode() ? " · exit code on" : ""}</Text></View>
          <Btn label="Show all apps" onPress={() => (showAll(), router.canDismiss() && router.dismissAll(), router.replace("/"))} />
        </Row>
      )}
      <Field value={find} onChangeText={setFind} placeholder="Find an app" accessibilityLabel="Find an app to show alone" />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {shown.map((a) => <Btn key={a.utopia.id} label={`${a.utopia.icon ?? ""} ${a.name}`.trim()} kind={pick === a.utopia.id ? "primary" : "ghost"} onPress={() => setPick(a.utopia.id)} />)}
      </View>
      <Field value={pin} onChangeText={(t) => setPin(t.replace(/\D/g, ""))} keyboardType="number-pad" secureTextEntry maxLength={12} placeholder={now && hasCode() ? "New exit code (empty keeps yours)" : "Exit code (optional, 4+ digits)"} accessibilityLabel="Exit code" />
      <Btn label={chosen ? `Show only ${chosen.name}` : "Choose an app first"} kind="primary" disabled={!chosen || (pin.length > 0 && pin.length < 4)} onPress={lock} />
      <Muted>With an exit code, coming back here takes Face ID or the code. {PIN_TIP[Platform.OS === "android" ? "android" : Platform.OS === "ios" ? "ios" : "web"]}</Muted>
    </Card>
  );
}

export default function Settings() {
  const [key, setKey] = useState(library.key());
  const [model, setModel] = useState(library.model());
  const [aiState, setAi] = useState("");
  const [results, setResults] = useState<Record<string, string>>({});
  const [apps, setApps] = useState(library.all());
  const [sources, setSources] = useState(library.sources().join("\n"));
  const [toast, say] = useToast();
  const [relay, setRelay] = useState(library.syncConfig()?.relay ?? "");
  const [code, setCode] = useState(library.syncConfig()?.code ?? "");
  const [pair, setPair] = useState("");
  const [home, setHome] = useState(homeStyle());
  const pickHome = (h: HomeStyle) => (globalThis.localStorage.setItem("utopia:home", h), setHome(h));
  const [folder, setFolder] = useState(globalThis.localStorage.getItem("utopia:folderName") ?? "");
  const [folderState, setFolderState] = useState(library.folderAt() ? `Last synced ${new Date(library.folderAt()).toLocaleString()}` : "Not connected");
  const [dav, setDav] = useState(() => { const d = JSON.parse(globalThis.localStorage.getItem("utopia:dav") ?? "null"); return d ? d.url.replace("://", `://${d.user ? `${d.user}:${d.pass}@` : ""}`) : ""; });
  const folderNow = async () => {
    setFolderState("Syncing…");
    try {
      setFolderState((await library.syncFolder(true)) ? `✓ ${library.ids().length} apps in sync · ${new Date().toLocaleTimeString()}` : "Not connected");
    } catch (e) {
      setFolderState(`✗ ${(e as Error).message}`);
    }
  };
  const saveDav = () => {
    try {
      const u = new URL(dav.trim()), user = decodeURIComponent(u.username), pass = decodeURIComponent(u.password);
      u.username = u.password = "";
      globalThis.localStorage.setItem("utopia:dav", JSON.stringify({ url: u.href, user, pass }));
      setFolder(u.host);
      void folderNow();
    } catch {
      globalThis.localStorage.removeItem("utopia:dav");
      setFolderState(dav.trim() ? "✗ That isn't a web address" : "Not connected");
    }
  };
  const [syncState, setSync] = useState(library.syncedAt() ? `Last synced ${new Date(library.syncedAt()).toLocaleString()}` : "Not set up");
  const syncNow = async () => {
    if (!relay.trim() || !code.trim()) return (library.setSync(null), setSync("Sync off"));
    library.setSync({ relay: relay.trim(), code: code.trim() });
    setSync("Syncing…");
    try {
      await library.sync();
      setApps(library.all());
      setSync(`✓ Synced ${library.ids().length} apps · ${new Date().toLocaleTimeString()}`);
    } catch (e) {
      setSync(`✗ ${(e as Error).message}`);
    }
  };

  const saveAi = async () => {
    library.setKey(key);
    library.setModel(model);
    if (!key.trim()) return setAi("Key removed");
    setAi("Testing…");
    try {
      setAi(`✓ ${provider(key.trim())}${model ? ` (${model})` : ""} · replied “${(await ask(client(key.trim(), model), "Reply with just: OK")).trim().slice(0, 40)}”`);
    } catch (e) {
      setAi(`✗ ${(e as Error).message.split("\n")[0]}`);
    }
  };
  const test = async (kind: string, args?: () => unknown) => {
    setResults((r) => ({ ...r, [kind]: "…" }));
    try {
      const v = await native(kind, args?.());
      setResults((r) => ({ ...r, [kind]: v === undefined && /^(pick|scan|addEvent)/.test(kind) ? "Cancelled" : `✓ ${show(v)}` }));
      if (kind === "record" && typeof v === "string" && v !== "recording") setResults((r) => ({ ...r, play: v }));
    } catch (e) {
      setResults((r) => ({ ...r, [kind]: `✗ ${(e as Error).message}` }));
    }
  };
  const saveSources = async () => {
    const list = sources.split(/\s+/).filter((s) => /^https?:\/\//.test(s));
    library.setSources(list);
    const got = await library.refresh();
    say(`${got.length} apps from ${list.length} source${list.length === 1 ? "" : "s"}`);
  };
  const appAction = (fn: () => void) => (fn(), setApps(library.all()));

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: "Settings" }} />
      <ScrollView contentContainerStyle={[page, { paddingBottom: 80 }]} keyboardShouldPersistTaps="handled">
      <QRSheet title="Scan on your other device to sync" text={pair} onClose={() => setPair("")} />
        <H>Home screen</H>
        <Card>
          <Row>
            {(Object.entries(HOMES) as [HomeStyle, string][]).map(([k, label]) => <Btn key={k} label={label} kind={home === k ? "primary" : "ghost"} onPress={() => pickHome(k)} />)}
          </Row>
          <Muted>{{ springboard: "Clock, widgets, pages of icons and a dock.", index: "A quiet page of lists: coming up, pinned, all apps.", command: "Search first, quick actions, recent apps." }[home]}</Muted>
        </Card>

        <H>One app only</H>
        <LockCard say={say} />

        <H>AI</H>
        <Card>
          <Muted>Your key stays on this device and only goes to its provider. sk-ant-… → Claude · AIza… → Gemini · sk-or-… → OpenRouter (any model) · other keys → OpenAI.</Muted>
          <Field value={key} onChangeText={setKey} secureTextEntry autoCapitalize="none" placeholder="API key" accessibilityLabel="API key" />
          <Field value={model} onChangeText={setModel} autoCapitalize="none" placeholder={`Model (default ${defaultModel(key)})`} accessibilityLabel="Model" />
          <Row>
            <Btn label="Save & test" kind="primary" onPress={saveAi} />
            <View style={{ flex: 1 }}><Muted>{aiState || provider(library.key()) || "No key yet: AI features are off"}</Muted></View>
          </Row>
        </Card>

        <H>Sync</H>
        <Card>
          <Muted>Use the same sync code on each of your devices. Everything is encrypted on the device with that code; the relay only stores ciphertext.</Muted>
          <Field value={relay} onChangeText={setRelay} autoCapitalize="none" placeholder="Relay URL, e.g. http://your-pi:8787" accessibilityLabel="Relay URL" />
          <Row>
            <Field style={{ flex: 1 }} value={code} onChangeText={setCode} autoCapitalize="none" placeholder="Sync code" accessibilityLabel="Sync code" />
            <Btn label="New" kind="ghost" onPress={() => setCode(newCode())} />
          </Row>
          <Row>
            <Btn label="Sync now" kind="primary" onPress={() => void syncNow()} />
            {relay.trim() && code.trim() ? <Btn icon="qr-code-2" label="Pair" kind="ghost" onPress={() => setPair(`utopia-sync:${JSON.stringify({ relay: relay.trim(), code: code.trim() })}`)} /> : <Btn icon="qr-code-scanner" label="Scan to pair" kind="ghost" onPress={() => router.push("/scan")} />}
            <View style={{ flex: 1 }}><Muted>{syncState}</Muted></View>
          </Row>
        </Card>

        <Btn icon="account-tree" label="Your data & workflows" onPress={() => router.push("/data")} />

        <H>Your folder</H>
        <Card>
          <Muted>Keep every app and its data as plain files in a folder that syncs: Google Drive, OneDrive, Dropbox, iCloud, or any folder rclone or Syncthing keeps in sync. Your other devices pick the same folder. Apps can also show your photos, videos and music from it.</Muted>
          <Row>
            <Btn icon="folder-open" label={folder ? "Change folder" : "Choose folder"} kind="primary" onPress={() => void pickFolder().then((n) => (setFolder(n), folderNow())).catch((e) => setFolderState(`✗ ${(e as Error).message}`))} />
            {folder ? <Btn icon="sync" label="Sync" kind="ghost" onPress={() => void folderNow()} /> : null}
            {folder ? <Btn icon="link-off" kind="ghost" onPress={() => void forgetFolder().then(() => (setFolder(""), setFolderState("Not connected")))} /> : null}
          </Row>
          <Muted>{folder ? `📁 ${folder} · ` : ""}{folderState}</Muted>
          <Field value={dav} onChangeText={setDav} autoCapitalize="none" placeholder="…or a WebDAV address (rclone serve webdav, Nextcloud): https://user:pass@host/Utopia/" accessibilityLabel="WebDAV address" onSubmitEditing={saveDav} />
        </Card>

        <H>Phone features</H>
        <Card>
          <Muted>What apps can use on this {Platform.OS === "web" ? "browser" : "phone"}. Tap Test to try each one for real.</Muted>
          {FEATURES.map(([kind, label, args]) => (
            <Row key={kind}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: c.text, fontSize: 16 }}>{label}</Text>
                {results[kind] ? <Text style={{ color: results[kind].startsWith("✗") ? c.danger : c.muted, fontSize: 13 }}>{results[kind]}</Text> : null}
              </View>
              {kind === "record" && results.play ? <Btn icon="play-arrow" onPress={() => void native("play", results.play)} /> : null}
              <Btn label="Test" onPress={() => void test(kind, args)} />
            </Row>
          ))}
        </Card>

        <H>Apps & permissions</H>
        <Card>
          {apps.length ? null : <Muted>No apps installed.</Muted>}
          {apps.map((a) => {
            const id = a.utopia.id, granted = library.granted(id), kb = Math.ceil(JSON.stringify(library.data(id) ?? {}).length / 1024);
            return (
              <View key={id} style={{ gap: 8 }}>
                <Row>
                  <Icon icon={a.utopia.icon} color={a.utopia.color} size={36} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.text, fontWeight: "600", fontSize: 16 }}>{a.name}</Text>
                    <Muted>{(a.utopia.permissions ?? []).join(" · ") || "no permissions"} · {granted ? "allowed" : "not allowed"} · {kb} KB</Muted>
                  </View>
                </Row>
                <Row>
                  {granted && a.utopia.permissions?.length ? <Btn label="Revoke" kind="ghost" onPress={() => appAction(() => library.revoke(id))} /> : null}
                  <Btn label="Clear data" kind="ghost" onPress={() => appAction(() => globalThis.localStorage.removeItem(`utopia:data:${id}`))} />
                  <Btn label="Remove" kind="danger" onPress={() => appAction(() => library.remove(id))} />
                </Row>
              </View>
            );
          })}
        </Card>

        <H>App sources</H>
        <Card>
          <Muted>A source is a link to a JSON list of app files. Their apps show up in Discover, and updates arrive from them.</Muted>
          <Field value={sources} onChangeText={setSources} multiline autoCapitalize="none" placeholder="https://example.com/repo.json (one per line)" accessibilityLabel="App sources" />
          <Btn label="Save & refresh" onPress={() => void saveSources()} />
        </Card>
      </ScrollView>
      {toast}
    </View>
  );
}
