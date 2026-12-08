import { Row, Section } from "../../renderer/ui";
import { shortcuts } from "../keys";
import { t } from "../strings";

/** The keyboard shortcuts (web and Mac only; nothing on phones). */
export function Shortcuts() {
  const list = shortcuts();
  return list.length ? <Section title={t("shortcuts.title")}>{list.map(([k, what]) => <Row key={k} title={what} sub={k} />)}</Section> : null;
}
