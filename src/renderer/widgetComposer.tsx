// New widget (ADR 0060): from the catalog, built by hand, or asked of the assistant. Each way ends in the one checker; a widget reads another app only after the
// person allows it (and says so in plain words); nothing is saved before the person has seen it.
import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { smallAI } from "../../packages/ai/brain";
import { library } from "../../packages/device/device";
import { widgetCatalog } from "../../packages/device/page";
import { assistantBrief, build, custom, fromAssistant, grants, LAYOUTS, type Layout, type WidgetDef } from "../../packages/device/widgets";
import { w as tw } from "../shell/strings/localize";
import type { RendererCatalog } from "./Surface";
import { WidgetView } from "./widget";
import { theme } from "./theme";

const c = theme.color;
const Btn = ({ label, on, tone, off }: { label: string; on: () => void; tone?: "primary"; off?: boolean }) => (
  <Pressable role="button" aria-label={label} disabled={off} onPress={on} style={{ minHeight: theme.minTarget, minWidth: theme.minTarget, paddingHorizontal: theme.space(3), justifyContent: "center", alignItems: "center", borderRadius: theme.round.md, backgroundColor: tone ? c.accent : c.bg, opacity: off ? 0.4 : 1 }}><Text style={{ color: c.text, fontWeight: "600" }}>{label}</Text></Pressable>
);
const nameOf = (app: string) => library.get(app)?.name ?? app;
const Says = ({ w }: { w: WidgetDef }) => <>{grants.says(w, nameOf).map((l) => <Text key={l} style={{ color: c.muted, fontSize: theme.size.sm }}>{tw(l)}</Text>)}</>;

/** A draft: previewed (reads nothing it isn't allowed), allowed per app, then saved and added. */
function Draft({ def, catalogs, host, onAdd }: { def: WidgetDef; catalogs: RendererCatalog[]; host: string; onAdd: (d: WidgetDef) => void }) {
  const [, tick] = useState(0), apps = [...new Set((def.sources ?? []).map((s) => s.app))], missing = apps.filter((a) => !grants.has(def.id, a)), [err, setErr] = useState("");
  return (
    <View style={{ gap: theme.space(2) }}>
      <WidgetView app="yours" def={def} size={def.sizes[0]} host={host} catalogs={catalogs} />
      <Says w={def} />
      {missing.map((a) => <Btn key={a} label={`${tw("Allow reading")} ${nameOf(a)}`} on={() => { grants.set(def.id, a, true); tick((n) => n + 1); }} />)}
      <Btn tone="primary" label={tw("Save and add")} off={!!missing.length} on={() => { try { onAdd(custom.save(def)); } catch (e) { setErr((e as Error).message); } }} />
      {err ? <Text role="alert" style={{ color: c.danger }}>{err}</Text> : null}
    </View>
  );
}

export function Composer({ catalogs, host, onAdd, onClose }: { catalogs: RendererCatalog[]; host: string; onAdd: (d: WidgetDef) => void; onClose: () => void }) {
  const [way, setWay] = useState<"catalog" | "build" | "ask" | null>(null), [draft, setDraft] = useState<WidgetDef | null>(null), [err, setErr] = useState("");
  const [title, setTitle] = useState(""), [app, setApp] = useState(""), [paths, setPaths] = useState(""), [layout, setLayout] = useState<Layout>("stat"), [prompt, setPrompt] = useState(""), [busy, setBusy] = useState(false);
  const field = { color: c.text, borderWidth: 1, borderColor: c.border, borderRadius: theme.round.md, padding: theme.space(2), minHeight: theme.minTarget };
  const ask = async () => {
    setErr(""); setDraft(null); setBusy(true);
    try {
      const ai = smallAI();
      if (!ai) return setErr(tw("No assistant is set up: add one in Settings, or build the widget by hand."));
      const sources = library.all().map((p) => ({ app: p.utopia.id, paths: Object.keys(library.data(p.utopia.id) ?? {}).filter((k) => !/^(ui|draft|view|\$)/.test(k)).map((k) => `/${k}`) })).filter((s) => s.paths.length).slice(0, 12);
      const reply = await ai.reply([{ role: "user", content: `${assistantBrief(sources)}\nWhat the person wants: ${prompt}` }], "low", "You write widget JSON only.");
      const r = fromAssistant(reply, () => true); // the person allows each app on the preview; the checker still refuses anything unknown
      if (r.ok) setDraft(r.widget); else setErr(tw(r.text));
    } catch { setErr(tw("The assistant couldn't answer: try again, or build it by hand.")); } finally { setBusy(false); }
  };
  return (
    <View style={{ gap: theme.space(3), padding: theme.space(3), backgroundColor: c.raised, borderRadius: theme.round.lg }}>
      <Text role="heading" aria-level={3} style={{ color: c.text, fontWeight: "700" }}>{tw("New widget")}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.space(2) }}>
        <Btn label={tw("From the catalog")} tone={way === "catalog" ? "primary" : undefined} on={() => { setWay("catalog"); setDraft(null); }} />
        <Btn label={tw("Build it")} tone={way === "build" ? "primary" : undefined} on={() => { setWay("build"); setDraft(null); }} />
        <Btn label={tw("Ask the assistant")} tone={way === "ask" ? "primary" : undefined} on={() => { setWay("ask"); setDraft(null); }} />
        <Btn label={tw("Close")} on={onClose} />
      </View>
      {way === "catalog" ? widgetCatalog.map((w) => (
        <View key={w.widget.id} style={{ gap: 2 }}>
          <Text style={{ color: c.text, fontWeight: "600" }}>{w.widget.title}</Text>
          <Text style={{ color: c.muted, fontSize: theme.size.sm }}>{w.about}</Text>
          <Btn label={`${tw("Review")} ${w.widget.title}`} on={() => setDraft({ ...w.widget })} />
        </View>)) : null}
      {way === "build" ? (
        <View style={{ gap: theme.space(2) }}>
          <TextInput aria-label={tw("Title")} placeholder={tw("Title")} value={title} onChangeText={setTitle} style={field} />
          <TextInput aria-label={tw("App id")} placeholder={tw("App (its id)")} value={app} onChangeText={setApp} style={field} autoCapitalize="none" />
          <TextInput aria-label={tw("What to read")} placeholder={tw("/balance, /bills")} value={paths} onChangeText={setPaths} style={field} autoCapitalize="none" />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.space(2) }}>{LAYOUTS.map((l) => <Btn key={l} label={tw(l[0].toUpperCase() + l.slice(1))} tone={layout === l ? "primary" : undefined} on={() => setLayout(l)} />)}</View>
          <Btn label={tw("Preview")} off={!title.trim() || !app.trim() || !paths.trim()} on={() => { setErr(""); setDraft(build({ title: title.trim(), layout, sources: [{ app: app.trim(), paths: paths.split(",").map((p) => `/${p.trim().replace(/^\//, "")}`).filter((p) => p !== "/") }] })); }} />
        </View>) : null}
      {way === "ask" ? (
        <View style={{ gap: theme.space(2) }}>
          <TextInput aria-label={tw("What should it show?")} placeholder={tw("What should it show?")} value={prompt} onChangeText={setPrompt} style={field} multiline />
          <Btn label={busy ? tw("Thinking") : tw("Make widget")} off={busy || !prompt.trim()} on={() => void ask()} />
        </View>) : null}
      {err ? <Text role="alert" style={{ color: c.danger }}>{err}</Text> : null}
      {draft ? <Draft def={draft} catalogs={catalogs} host={host} onAdd={onAdd} /> : null}
    </View>
  );
}
