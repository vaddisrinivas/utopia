import { Redirect, Stack } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import { ACCENTS, theme, variants } from "../renderer/theme";
import { Banner, Btn, Card, Empty, Field, H, Muted, page, Row, Section } from "../renderer/ui";
import { w } from "../shell/strings/localize";

const { size: t, round: r, space: s } = theme;
type Palette = ReturnType<typeof variants>[number]["palette"];
const ROLES = ["bg", "surface", "raised", "border", "text", "muted", "accent", "danger", "good", "warn"] as const;

/** One palette's tokens drawn in that palette (a screen draws in the theme it was loaded with, so the other variants are shown as specimens). */
function Specimen({ id, p }: { id: string; p: Palette }) {
  return (
    <View style={{ backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: r.lg, padding: s(4), gap: s(3) }} accessibilityLabel={id}>
      <Text style={{ color: p.text, fontSize: t.lg, fontWeight: "700" }}>{id}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s(2) }}>
        {ROLES.map((k) => (
          <View key={k} style={{ width: 84, gap: s(1) }}>
            <View style={{ height: 32, borderRadius: r.sm, backgroundColor: p[k], borderColor: p.border, borderWidth: 1 }} />
            <Text style={{ color: p.muted, fontSize: t.xs }}>{k}</Text>
          </View>
        ))}
      </View>
      <View style={{ backgroundColor: p.surface, borderRadius: r.md, padding: s(3), gap: s(1), ...theme.elevation(1) }}>
        <Text style={{ color: p.text, fontSize: t.xl, fontWeight: "700" }}>{w("Heading")}</Text>
        <Text style={{ color: p.text, fontSize: t.lg }}>{w("Body text reads at this size.")}</Text>
        <Text style={{ color: p.muted, fontSize: t.sm }}>{w("Muted text for notes and captions.")}</Text>
        <View style={{ flexDirection: "row", gap: s(2), marginTop: s(2) }}>
          <View style={{ backgroundColor: p.accent, borderRadius: r.pill, paddingVertical: s(2), paddingHorizontal: s(4) }}><Text style={{ color: p.accentText, fontSize: t.md, fontWeight: "600" }}>{w("Primary")}</Text></View>
          <View style={{ backgroundColor: p.raised, borderRadius: r.pill, paddingVertical: s(2), paddingHorizontal: s(4) }}><Text style={{ color: p.text, fontSize: t.md, fontWeight: "600" }}>{w("Default")}</Text></View>
          <View style={{ backgroundColor: p.raised, borderRadius: r.pill, paddingVertical: s(2), paddingHorizontal: s(4) }}><Text style={{ color: p.danger, fontSize: t.md, fontWeight: "600" }}>{w("Danger")}</Text></View>
        </View>
      </View>
      <View style={{ flexDirection: "row", gap: s(1) }}>{p.series.map((c) => <View key={c} style={{ flex: 1, height: 12, borderRadius: r.sm, backgroundColor: c }} />)}</View>
    </View>
  );
}

/** The design page: every token and every shell component, in each theme (light, dark and their high-contrast versions) and the accents. */
function Design() {
  return (
    <ScrollView contentContainerStyle={[page, { paddingBottom: 60 }]}>
      <Stack.Screen options={{ title: w("Design") }} />
      <Muted>{w("Everything on screen is built from these tokens. Apps get only the theme and an accent.")}</Muted>
      <Section title={w("Themes")}>{variants().map((v) => <Specimen key={v.id} id={v.id} p={v.palette} />)}</Section>
      <Section title={w("Accents")}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s(2) }}>
          {Object.entries(ACCENTS).map(([k, hex]) => <View key={k} style={{ backgroundColor: hex ?? theme.color.accent, borderRadius: r.pill, paddingVertical: s(1.5), paddingHorizontal: s(3) }}><Text style={{ color: theme.color.accentText, fontSize: t.sm }}>{k}</Text></View>)}
        </View>
      </Section>
      <Section title={w("Type, corners, spacing, elevation and motion")}>
        <Card>
          {(Object.keys(t) as (keyof typeof t)[]).map((k) => <Text key={k} style={{ color: theme.color.text, fontSize: t[k] }}>{k} · {t[k]}</Text>)}
          <Text style={{ color: theme.color.muted, fontSize: t.sm }}>{Object.entries(r).map(([k, v]) => `${k} ${v}`).join(" · ")} · {[1, 2, 3, 4, 5].map((n) => `space(${n}) ${s(n)}`).join(" · ")}</Text>
          <Text style={{ color: theme.color.muted, fontSize: t.sm }}>{Object.entries(theme.motion).map(([k, v]) => `${k} ${v}`).join(" · ")}</Text>
          <View style={{ flexDirection: "row", gap: s(3) }}>{([0, 1, 2, 3] as const).map((l) => <View key={l} style={{ width: 56, height: 56, borderRadius: r.md, backgroundColor: theme.color.surface, ...theme.elevation(l) }} />)}</View>
        </Card>
      </Section>
      <Section title={w("Components (in the theme you use now)")}>
        <H>{w("Heading")}</H>
        <Row>
          <Btn label={w("Primary")} kind="primary" onPress={() => undefined} />
          <Btn label={w("Default")} onPress={() => undefined} />
          <Btn label={w("Ghost")} kind="ghost" onPress={() => undefined} />
          <Btn label={w("Danger")} kind="danger" onPress={() => undefined} />
        </Row>
        <Field placeholder={w("A field")} accessibilityLabel={w("A field")} />
        <Card><Row title={w("A list row")} sub={w("With a line of detail")} /></Card>
        <Banner>{w("A banner says what needs you")}</Banner>
        <Empty icon="inbox" title={w("An empty state")} note={w("Says what goes here and how to add it.")} />
      </Section>
    </ScrollView>
  );
}

// A developer screen: only in builds made with EXPO_PUBLIC_UTOPIA_DEBUG=1 (as /debug); any other build sends it home.
export default process.env.EXPO_PUBLIC_UTOPIA_DEBUG === "1" ? Design : () => <Redirect href="/" />;
