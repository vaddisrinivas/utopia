import { useState } from "react";
import { Btn, Muted, Row, Section } from "../../renderer/ui";
import { exportBackup, pickBackup, preview, restoreBackup, type Backup } from "../../utopia/backup";
import type { SectionProps } from ".";
import { t } from "../strings";

/** Everything in one file you keep: export it, or bring one back by merging it in or replacing what's here. No keys or sync codes go in it. */
export function BackupSection({ say, changed }: SectionProps) {
  const [file, setFile] = useState<Backup | null>(null), [sure, setSure] = useState(false);
  const fail = (e: unknown) => say((e as Error).message.split("\n")[0]);
  const n = file && preview(file);
  const done = (how: "merge" | "replace") => {
    try {
      restoreBackup(file!, how);
      say(how === "merge" ? t("backup.merged") : t("backup.replaced"));
      setFile(null);
      setSure(false);
      changed();
    } catch (e) {
      fail(e);
    }
  };
  return (
    <Section title={t("backup.title")}>
      <Muted>{t("backup.about")}</Muted>
      <Row>
        <Btn icon="file-download" label={t("backup.export")} kind="primary" onPress={() => void exportBackup().then(() => say(t("backup.exported")), fail)} />
        <Btn icon="file-upload" label={t("backup.import")} a11y={t("backup.importA11y")} kind="ghost" onPress={() => void pickBackup().then((b) => (setSure(false), b && setFile(b)), fail)} />
      </Row>
      {n && (
        <>
          <Muted>{t("backup.summary", n) + (file?.at ? t("backup.from", { date: new Date(file.at).toLocaleDateString() }) : "")}</Muted>
          <Muted>{t("backup.how")}</Muted>
          {sure ? (
            <Row>
              <Btn label={t("backup.sure")} kind="danger" onPress={() => done("replace")} />
              <Btn label={t("common.cancel")} kind="ghost" onPress={() => setSure(false)} />
            </Row>
          ) : (
            <Row>
              <Btn label={t("backup.merge")} kind="primary" onPress={() => done("merge")} />
              <Btn label={t("backup.replace")} kind="danger" onPress={() => setSure(true)} />
              <Btn label={t("common.cancel")} kind="ghost" onPress={() => setFile(null)} />
            </Row>
          )}
        </>
      )}
    </Section>
  );
}
