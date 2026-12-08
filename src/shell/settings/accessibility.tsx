import { reloadAppAsync } from "expo";
import { HIGH_CONTRAST_KEY, REDUCE_MOTION, REDUCE_MOTION_KEY, TEXT_SCALES, TEXT_SCALE_KEY } from "../../renderer/theme";
import { Btn, Muted, Row, Section } from "../../renderer/ui";
import type { StringKey } from "../strings/en";
import { t } from "../strings";

const get = (k: string) => globalThis.localStorage.getItem(k);
/** Each choice is read as the app loads (so no flash), so a change saves and reloads (a page reload on the web). */
const set = (k: string, v: string, now: string) => v !== now && (globalThis.localStorage.setItem(k, v), void reloadAppAsync("Accessibility changed"));

const CONTRAST = ["off", "on"] as const;

/** A row of pills where one is chosen. */
const Pills = ({ keys, now, prefix, onPick }: { keys: readonly string[]; now: string; prefix: string; onPick: (k: string) => void }) => (
  <Row>{keys.map((k) => <Btn key={k} label={t(`${prefix}.${k}` as StringKey)} kind={now === k ? "primary" : "ghost"} onPress={() => onPick(k)} />)}</Row>
);

/** Accessibility: text size, high contrast and reduce motion. */
export function Accessibility() {
  const scale = get(TEXT_SCALE_KEY) ?? "default";
  const contrast = get(HIGH_CONTRAST_KEY) === "on" ? "on" : "off";
  const motion = get(REDUCE_MOTION_KEY) ?? "system";
  return (
    <Section title={t("accessibility.title")}>
      <Row title={t("accessibility.textScale")} />
      <Pills keys={TEXT_SCALES} now={scale} prefix="accessibility.scale" onPick={(k) => set(TEXT_SCALE_KEY, k, scale)} />
      <Row title={t("accessibility.contrast")} />
      <Pills keys={CONTRAST} now={contrast} prefix="accessibility.contrast" onPick={(k) => set(HIGH_CONTRAST_KEY, k, contrast)} />
      <Row title={t("accessibility.motion")} />
      <Pills keys={REDUCE_MOTION} now={motion} prefix="accessibility.motion" onPick={(k) => set(REDUCE_MOTION_KEY, k, motion)} />
      <Muted>{t("accessibility.note")}</Muted>
    </Section>
  );
}
