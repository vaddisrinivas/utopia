import { Btn, Muted, Section } from "../../renderer/ui";
import { showIntro } from "../Intro";
import { t } from "../strings";

/** The first-run intro, again. */
export function Welcome() {
  return (
    <Section title={t("welcome.title")}>
      <Muted>{t("welcome.note")}</Muted>
      <Btn label={t("welcome.show")} kind="ghost" onPress={showIntro} />
    </Section>
  );
}
