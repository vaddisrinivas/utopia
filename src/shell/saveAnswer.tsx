import { router } from "expo-router";
import { Text, View } from "react-native";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { Btn, Icon, Muted, Row, toast } from "../renderer/ui";
import { library } from "../utopia/device";
import { drop, dropTargets } from "../utopia/home";
import { acceptsOf, initialData, type UtopiaPackage } from "../utopia/package";

import { w } from "./strings/localize";
/** The idea Create starts from: what was asked and what came back. Kept short enough for a route param. */
export const ideaOf = (q: string, a: string) => `Make an app for this.\n\nI asked: ${q.trim()}\n\nThe answer: ${a.trim()}`.slice(0, 1500);
export const createRoute = (q: string, a: string) => ({ pathname: "/create" as const, params: { d: ideaOf(q, a) } });

/** Lists of apps you've allowed that can take text: ones that declare a text field first, then ones whose items have a text-like field (or none yet). */
export function noteTargets(text: string) {
  const apps = library.all().filter((a) => library.granted(a.utopia.id));
  return dropTargets(apps, { text }, (id) => library.usage()[id]?.at ?? 0).filter((t) => {
    const a = acceptsOf(t.app, t.key);
    if (a) return !!a.text;
    const d = ((library.data(t.app.utopia.id) ?? initialData(t.app))[t.key] ?? []) as Record<string, unknown>[], like = d.find((i) => i && typeof i === "object");
    return !like || Object.entries(like).some(([k, v]) => k !== "id" && typeof v === "string" && !/^\d{4}-\d{2}-\d{2}/.test(v));
  });
}

/** Keeps the answer in a list; returns the app's name for the toast. */
const saveNote = (app: UtopiaPackage, key: string, text: string) => (drop(app, key, { text }), app.name);

const { color: c, size: t, space: s } = theme;

/** Which list keeps an answer: installed apps you've allowed that take text; if none do, say so and point to Discover. */
export function SaveTo({ text, onDone }: { text: string; onDone: () => void }) {
  const targets = noteTargets(text);
  return (
    <View style={{ gap: s(2) }}>
      <Text style={{ color: c.text, fontSize: t.lg, fontWeight: "700" }}>{w("Save as a note in…")}</Text>
      {targets.map((x) => (
        <Row key={`${x.app.utopia.id}/${x.key}`} accessibilityLabel={w("Save to {name} {key}", { name: x.app.name, key: x.key })} left={<Icon icon={x.app.utopia.icon} color={x.app.utopia.color} size={36} />} title={x.app.name} sub={x.key} right={glyph("add-circle-outline", 24, c.accent)}
          onPress={() => (toast(w("Saved to {p1}", { p1: saveNote(x.app, x.key, text) })), onDone())} />
      ))}
      {!targets.length ? (
        <>
          <Muted>{w("None of your apps can keep a note yet. Get one that can.")}</Muted>
          <Btn label={w("Open Discover")} kind="primary" onPress={() => (onDone(), router.push("/discover"))} />
        </>
      ) : null}
    </View>
  );
}

