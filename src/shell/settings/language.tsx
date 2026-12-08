import { reloadAppAsync } from "expo";
import { Btn, Muted, Row, Section } from "../../renderer/ui";
import { LANG_KEY, LANGUAGES, setLang, t, type Lang } from "../strings";

/** Utopia's own words: the device's language or one picked here. Like Appearance, a change saves and reloads. */
export function Language() {
  const now = (globalThis.localStorage.getItem(LANG_KEY) as Lang | null) ?? null;
  const pick = (l: Lang | null) => l !== now && (setLang(l), void reloadAppAsync("Language changed"));
  return (
    <Section title={t("language.title")}>
      <Row>
        <Btn label={t("language.device")} kind={now === null ? "primary" : "ghost"} onPress={() => pick(null)} />
        {(Object.entries(LANGUAGES) as [Lang, (typeof LANGUAGES)[Lang]][]).map(([k, [name]]) => <Btn key={k} label={name} kind={now === k ? "primary" : "ghost"} onPress={() => pick(k)} />)}
      </Row>
      <Muted>{t("language.note")}</Muted>
    </Section>
  );
}
