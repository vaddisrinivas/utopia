import { router } from "expo-router";
import { glyph } from "../../renderer/kit";
import { theme } from "../../renderer/theme";
import { Row, Section } from "../../renderer/ui";
import { showIntro } from "../Intro";
import { t } from "../strings";

/** Settings › Help: the user guide and reference at /docs (bundled, so it opens offline too), and the first-run intro again. */
export function Help() {
  const c = theme.color;
  return (
    <Section title="Help">
      <Row left={glyph("help-outline", 22, c.muted)} title="User guide" sub="How each feature works, and on which device" onPress={() => router.push("/docs" as never)} accessibilityLabel="Open the user guide" />
      <Row left={glyph("menu-book", 22, c.muted)} title="Reference" sub="App files, components, native ops, connectors" onPress={() => router.push("/docs/reference/index" as never)} accessibilityLabel="Open the reference" />
      <Row left={glyph("waving-hand", 22, c.muted)} title={t("welcome.show")} sub={t("welcome.note")} onPress={showIntro} accessibilityLabel={t("welcome.show")} />
    </Section>
  );
}
