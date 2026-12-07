import * as Clipboard from "expo-clipboard";
import { Stack, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BackHandler, Platform, ScrollView, Text, View } from "react-native";
import { AppView } from "../../renderer/AppView";
import { theme } from "../../renderer/theme";
import { Btn, Field, H, HeadBtn, Icon, Muted, page, QRSheet, useToast } from "../../renderer/ui";
import { ask, client } from "../../utopia/ai";
import { catalog } from "../../utopia/bundled";
import { library, linkFor, native, sharePackage } from "../../utopia/device";
import { fingerprint, rev } from "../../utopia/sign";
import { gate, initialData, type UtopiaPackage } from "../../utopia/package";
import { targets } from "../../utopia/flows";
import { linked } from "../../utopia/home";
import { canUseFace, hasCode, lockedApp, pass } from "../../utopia/lock";
import { AppRuntime } from "../../utopia/runtime";
import { isToolApp } from "../../utopia/tools/app";

const WHY: Record<string, string> = { ai: "Ask AI (uses your key)", share: "Share text", camera: "Camera & photos", location: "Your location", notify: "Reminders & notifications", web: "Open web links", motion: "Step count", microphone: "Microphone (dictation & voice notes)", contacts: "Pick a contact", calendar: "Add calendar events", biometrics: "Face ID / fingerprint lock", files: "Pick files and see your folder's files", nfc: "Read NFC tags", flows: "Run workflows between apps you opt in" };

/** What an app may touch: an update that asks for more waits for Discover › Update instead of arriving on its own. */
const asks = (p: UtopiaPackage) => JSON.stringify([p.utopia.permissions, p.utopia.hosts, p.utopia.uses]);

const useLabel = (use: string) => {
  const [app, key] = use.split("/"), src = library.get(app);
  return `Read your ${src?.name ?? app} › ${key}${library.get(app) ? "" : " (install it to connect)"}`;
};

/** One app only, with an exit code: Face ID / fingerprint or the code opens Settings, where it changes. */
function UnlockSheet({ onClose }: { onClose: () => void }) {
  const [pin, setPin] = useState(""), [face, setFace] = useState(false), [wrong, setWrong] = useState(false);
  useEffect(() => void canUseFace().then(setFace), []);
  const done = (ok: boolean) => (ok ? (onClose(), router.push("/settings")) : setWrong(true));
  return (
    <View style={{ gap: 10, padding: 12, borderBottomWidth: 1, borderColor: theme.color.border }}>
      <Muted>Only this app shows. Enter the exit code to change that in Settings.</Muted>
      {face && <Btn label="Use Face ID" kind="primary" onPress={() => void pass().then(done)} />}
      <Field value={pin} onChangeText={(t) => {
        const p = t.replace(/\D/g, "");
        setPin(p), setWrong(false);
        if (p.length >= 4) void pass(p).then((ok) => ok && done(true)); // the right code opens at once: the number pad has no Return key
      }} keyboardType="number-pad" secureTextEntry maxLength={12} placeholder="Exit code" accessibilityLabel="Exit code" onSubmitEditing={() => void pass(pin).then(done)} />
      {wrong && <Text style={{ color: theme.color.danger }}>That code doesn't match.</Text>}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Btn label="Open Settings" kind={face ? "default" : "primary"} disabled={pin.length < 4} onPress={() => void pass(pin).then(done)} />
        <Btn label="Cancel" kind="ghost" onPress={onClose} />
      </View>
    </View>
  );
}

export default function AppScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [pkg, setPkg] = useState(() => library.get(id) ?? null), [missing, setMissing] = useState(false);
  useEffect(() => { // not installed yet: get it from the built-in catalog; installed from it: take a newer version (your data stays)
    const listed = catalog().then((l) => l.find((p) => p.utopia.id === id));
    if (!pkg) void listed.then((p) => p ? library.fetchApp(p) : Promise.reject())
      .then((p) => (library.install(p), setPkg(p))).catch(() => setMissing(true));
    else if (library.signer(id)) void listed.then((p) => p && rev(p) !== rev(pkg) ? library.fetchApp(p) : undefined)
      .then((p) => p && asks(p) === asks(pkg) && (library.install(p), setPkg(p))).catch(() => undefined); // install refuses another publisher's copy
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [granted, setGranted] = useState(() => library.granted(id));
  const [menu, setMenu] = useState(false);
  const [locked, setLocked] = useState(lockedApp() === id), [leaving, setLeaving] = useState(false);
  useFocusEffect(useCallback(() => setLocked(lockedApp() === id), [id])); // Settings may have changed it
  useEffect(() => { // the one app shown: Android's back button stays here
    if (!locked) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, [locked]);
  const [qr, setQr] = useState({ title: "", text: "" });
  const [gen, setGen] = useState(0);
  const [toast, say] = useToast();
  const perms = pkg?.utopia.permissions ?? [];
  const allowed = granted || (!!pkg && isToolApp(pkg)); // built-in tools are part of Utopia: no consent screen

  const runtime = useMemo(() => {
    if (!pkg || (!allowed && (perms.length || pkg.utopia.uses?.length))) return null;
    return new AppRuntime(pkg, library.data(id), {
      save: (d) => library.save(id, d),
      toast: say,
      ask: library.key() ? (p) => ask(client(library.key(), library.model()), p) : undefined,
      linked: () => ({ ...linked(pkg), ...(perms.includes("flows") ? { $targets: targets() } : {}) }) as never,
      native: (kind, args) => {
        const no = gate(pkg.utopia, kind, args);
        if (no) throw new Error(`${pkg.name} ${no}`);
        if (kind === "notify") library.note({ app: id, title: String((args as { title?: string })?.title ?? pkg.name), body: String((args as { body?: string })?.body ?? "") });
        return native(kind, args);
      },
    });
    // gen: rebuild after reset
  }, [pkg, allowed, gen]); // eslint-disable-line react-hooks/exhaustive-deps
  // Another device changed this app's data: reload it.
  useEffect(() => library.onSynced(() => {
    const { $apps: _, ...own } = runtime?.data ?? {};
    if (runtime && JSON.stringify(library.data(id) ?? null) !== JSON.stringify(own)) setGen((g) => g + 1);
    else runtime?.relink();
  }), [runtime, id]);
  useFocusEffect(useCallback(() => runtime?.relink(), [runtime])); // you may have changed a linked app meanwhile
  useEffect(() => void library.sync().catch(() => undefined), [id]);
  useEffect(() => void (runtime && library.opened(id)), [!!runtime]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!pkg) return <Muted>{missing ? "App not found." : "Loading…"}</Muted>;
  const title = locked
    ? <Stack.Screen options={{ title: pkg.name, headerBackVisible: false, gestureEnabled: false, headerLeft: () => null, headerRight: () => (hasCode() ? <HeadBtn label="🔒" onPress={() => setLeaving((l) => !l)} /> : <HeadBtn icon="settings" onPress={() => router.push("/settings")} />) }} />
    : <Stack.Screen options={{ title: pkg.name, headerRight: () => <HeadBtn icon="more-horiz" onPress={() => setMenu((m) => !m)} /> }} />;

  if (!runtime)
    return (
      <View style={{ flex: 1 }}>
      {title}
      {leaving && <UnlockSheet onClose={() => setLeaving(false)} />}
      <ScrollView contentContainerStyle={[page, { alignItems: "center", paddingTop: 48 }]}>
        <Icon icon={pkg.utopia.icon} color={pkg.utopia.color} size={88} />
        <H>{pkg.name}</H>
        <Muted>{pkg.description}</Muted>
        <View style={{ alignSelf: "stretch", backgroundColor: theme.color.surface, borderRadius: 16, padding: 16, gap: 8 }}>
          <Text style={{ color: theme.color.text, fontWeight: "600" }}>This app would like:</Text>
          {perms.map((p) => <Muted key={p}>• {WHY[p] ?? p}</Muted>)}
          {pkg.utopia.hosts?.length ? <Muted>• Load content from {pkg.utopia.hosts.join(", ")}</Muted> : null}
          {(pkg.utopia.uses ?? []).map((u) => <Muted key={u}>• {useLabel(u)}</Muted>)}
          {pkg.utopia.shares?.length ? <Muted>It lets other apps you approve read: {pkg.utopia.shares.join(", ")}.</Muted> : null}
          <Muted>It can't run code or reach anything else. Your data stays on this device.</Muted>
          <Muted>{library.signer(id) ? `✓ Signed by publisher ${fingerprint(library.signer(id))}` : "Not signed: only open apps you trust."}</Muted>
        </View>
        <Btn label="Allow & open" kind="primary" onPress={() => (library.grant(id), setGranted(true))} />
      </ScrollView>
      </View>
    );

  const share = async () => {
    const link = linkFor(pkg);
    if (Platform.OS === "web" && navigator.share) await navigator.share({ title: pkg.name, url: link }).catch(() => undefined);
    else (await Clipboard.setStringAsync(link), say("Link copied — anyone can open it"));
  };
  const actions: [string, () => void][] = [
    ["QR", () => setQr({ title: pkg.name, text: linkFor(pkg) })],
    ["QR with my data", () => setQr({ title: `${pkg.name} + your data`, text: linkFor(pkg, library.data(id)) })],
    ["Share link", share],
    ["Share file", () => void sharePackage(pkg)],
    ["Remix with AI", () => router.push({ pathname: "/create", params: { base: id } })],
    ["Reset data", () => (library.save(id, {}), globalThis.localStorage.removeItem(`utopia:data:${id}`), setGen((g) => g + 1), setMenu(false))],
    ["Remove", () => (library.remove(id), router.back())],
  ];

  return (
    <View style={{ flex: 1 }}>
      {title}
      <QRSheet {...qr} onClose={() => setQr({ title: "", text: "" })} />
      {leaving && <UnlockSheet onClose={() => setLeaving(false)} />}
      {menu && !locked && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 12, borderBottomWidth: 1, borderColor: theme.color.border }}>
          {actions.map(([label, fn]) => <Btn key={label} label={label} kind={label === "Remove" ? "danger" : "default"} onPress={fn} />)}
        </View>
      )}
      <ScrollView contentContainerStyle={page} keyboardShouldPersistTaps="handled">
        <AppView key={gen} runtime={runtime} />
      </ScrollView>
      {toast}
    </View>
  );
}
