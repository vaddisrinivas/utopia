import { router } from "expo-router";
import { glyph } from "../../renderer/kit";
import { theme } from "../../renderer/theme";
import { Row, Section } from "../../renderer/ui";

/** Settings › Help: the user guide and reference at /docs (bundled, so it opens offline too). */
export function Help() {
  const c = theme.color;
  return (
    <Section title="Help">
      <Row left={glyph("help-outline", 22, c.muted)} title="User guide" sub="How each feature works, and what works on which device" onPress={() => router.push("/docs" as never)} accessibilityLabel="Open the user guide" />
      <Row left={glyph("menu-book", 22, c.muted)} title="Reference" sub="The app file format, components, native ops, connectors and triggers" onPress={() => router.push("/docs/reference/index" as never)} accessibilityLabel="Open the reference" />
    </Section>
  );
}
