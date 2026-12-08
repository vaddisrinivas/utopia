import { useState } from "react";
import { Btn, Field, Muted, Section } from "../../renderer/ui";
import { library } from "../../utopia/device";
import type { SectionProps } from ".";
import { t } from "../strings";

/** Links to lists of app files: their apps show in Discover, and updates come from them. */
export function Sources({ say }: SectionProps) {
  const [sources, setSources] = useState(library.sources().join("\n"));
  const save = async () => {
    const list = sources.split(/\s+/).filter((x) => /^https?:\/\//.test(x));
    library.setSources(list);
    const got = await library.refresh();
    say([t(list.length === 1 ? "sources.got1" : "sources.got", { apps: got.length, n: list.length }), ...library.sourceWarnings()].join(". "));
  };
  return (
    <Section title={t("sources.title")}>
      <Muted>{t("sources.note")}</Muted>
      <Field value={sources} onChangeText={setSources} multiline autoCapitalize="none" placeholder={t("sources.placeholder")} accessibilityLabel={t("sources.title")} />
      <Btn label={t("sources.save")} onPress={() => void save()} />
    </Section>
  );
}
