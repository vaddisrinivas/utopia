import { useState } from "react";
import { glyph } from "../../renderer/kit";
import { theme } from "../../renderer/theme";
import { Btn, Field, Muted, Row, Section } from "../../renderer/ui";
import { BRAND } from "../../brand";
import { pickBackup, preview, restoreBackup, type Backup } from "../../utopia/backup";
import { backupNow, listBackups, openTarget, plan, readBackup, setPlan, TARGETS, targetName, type Plan, type Target } from "../../utopia/backups";
import { bakedClient, cloudOn, CLOUDS, connectCloud, forgetCloud } from "../../utopia/clouds";
import { More } from "./more";
import type { SectionProps } from ".";
import { t } from "../strings";

const { color: c } = theme;
const when = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const dateOf = (name: string) => { const [y, mo, d, h = "000000"] = name.replace(/^utopia-backup-|\.json$/g, "").split("-"); return when(new Date(+y, +mo - 1, +d, +h.slice(0, 2), +h.slice(2, 4)).getTime()); };

/**
 * Everything in one file, kept where you choose: a file here, your Storage folder, OneDrive or Dropbox (backups.ts); by hand or daily or
 * weekly. Bring one back from that place or any file, by merging it in or replacing what's here. No keys or sync codes go in it.
 */
export function BackupSection({ say, changed }: SectionProps) {
  const [file, setFile] = useState<Backup | null>(null), [sure, setSure] = useState(false);
  const [p, setP] = useState(plan), [found, setFound] = useState<string[] | null>(null), [client, setClient] = useState("");
  const fail = (e: unknown) => say((e as Error).message.split("\n")[0]);
  const update = (x: Partial<Plan>) => (setPlan(x), setP(plan()), x.to && setFound(null));
  const folder = targetName("folder"), on = (to: Target) => (to === "file" ? true : to === "folder" ? !!folder : cloudOn(to));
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
  const now = () => void backupNow(true).then(() => (setP(plan()), setFound(null), say(t("backup.exported", { to: targetName(p.to) }))), fail);
  const find = async (name?: string) => {
    try {
      const s = p.to !== "file" && (await openTarget(p.to, true));
      if (!s) throw new Error(t("backup.off"));
      if (!name) return setFound(await listBackups(s));
      setSure(false);
      setFile(await readBackup(s, name));
    } catch (e) {
      fail(e);
    }
  };
  const sub = (to: Target) => (to === "file" ? t("backup.fileSub") : to === "folder" ? (folder ? t("backup.folderSub") : t("backup.noFolder")) : on(to) ? t("backup.cloudSub", { app: BRAND.name }) : t("backup.off"));
  const cloud = p.to === "onedrive" || p.to === "dropbox" ? p.to : null;
  return (
    <Section title={t("backup.title")}>
      <Muted>{t("backup.about")}</Muted>
      <Muted>{t("backup.to")}</Muted>
      {TARGETS.map((to) => (
        <Row key={to} left={glyph(p.to === to ? "radio-button-checked" : "radio-button-unchecked", 22, p.to === to ? c.accent : c.muted)} title={to === "folder" ? folder || "A folder" : to === "file" ? t("backup.file") : CLOUDS[to].name} sub={sub(to)} checked={p.to === to} onPress={() => update({ to })} accessibilityLabel={`${t("backup.to")} ${to === "file" ? t("backup.file") : targetName(to) || "a folder"}`} />
      ))}
      {/* OneDrive and Dropbox: their own sign-in; a build without a client id for it asks for yours */}
      {cloud && !on(cloud) ? (
        <Row>
          {bakedClient(cloud) ? null : <Field value={client} onChangeText={setClient} autoCapitalize="none" autoCorrect={false} placeholder={t("backup.clientId", { name: CLOUDS[cloud].name })} accessibilityLabel={t("backup.clientId", { name: CLOUDS[cloud].name })} style={{ flex: 1 }} />}
          <Btn icon="link" label={t("backup.connect", { name: CLOUDS[cloud].name })} kind="ghost" onPress={() => void connectCloud(cloud, bakedClient(cloud) || client).then((name) => (setClient(""), setP(plan()), say(`${name} connected`)), fail)} />
        </Row>
      ) : cloud ? <Row><Btn icon="link-off" label={t("backup.disconnect", { name: CLOUDS[cloud].name })} kind="ghost" onPress={() => (forgetCloud(cloud), setP(plan()), setFound(null))} /></Row> : null}
      <Row>
        <Muted>{t("backup.auto")}</Muted>
        {(["off", "day", "week"] as const).map((e) => <Btn key={e} small label={t(e === "off" ? "backup.never" : e === "day" ? "backup.day" : "backup.week")} kind={p.every === e ? "primary" : "ghost"} disabled={p.to === "file" && e !== "off"} onPress={() => update({ every: e })} />)}
      </Row>
      <Muted>{p.to === "file" ? t("backup.autoFile") : t("backup.autoAbout", { keep: p.keep })}</Muted>
      <More open={p.seal}>
        <Row left={glyph(p.seal ? "check-box" : "check-box-outline-blank", 22, p.seal ? c.accent : c.muted)} title={t("backup.seal")} sub={t("backup.sealSub")} checked={p.seal} onPress={() => update({ seal: !p.seal })} accessibilityLabel={t("backup.seal")} />
      </More>
      <Muted>{p.last ? t("backup.last", { when: when(p.last.at), to: p.last.to }) : t("backup.none")}{p.fail ? ` · ${t("backup.failed", { msg: p.fail.msg })}` : ""}</Muted>
      <Row>
        <Btn icon="backup" label={t("backup.export")} kind="primary" disabled={!on(p.to)} onPress={now} />
        {p.to !== "file" ? <Btn icon="history" label={t("backup.find")} kind="ghost" disabled={!on(p.to)} onPress={() => void find()} /> : null}
        <Btn icon="file-upload" label={t("backup.import")} a11y={t("backup.importA11y")} kind="ghost" onPress={() => void pickBackup().then((b) => (setSure(false), b && setFile(b)), fail)} />
      </Row>
      {found ? (found.length ? found.map((name) => <Row key={name} left={glyph("restore", 22, c.muted)} title={dateOf(name)} sub={name} onPress={() => void find(name)} accessibilityLabel={`Restore the backup from ${dateOf(name)}`} />) : <Muted>{t("backup.found")}</Muted>) : null}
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
