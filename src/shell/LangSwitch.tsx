import { useState } from "react";
import { Btn, Menu, type MenuItem } from "../renderer/ui";
import { command } from "./commands";
import { lang, langName, languages, t } from "./strings";

/** One tap to change the language: the current one on a button, every language and Match device on its menu. The change shows at once (no reload); it is remembered here and syncs to your other devices. */
export function LangSwitch({ small = true }: { small?: boolean }) {
  const [open, setOpen] = useState(false), now = lang(), set = (value: string) => void command("set_language", { value });
  const items: MenuItem[] = [
    { label: t("language.device"), icon: "smartphone", onPress: () => set("device") },
    ...languages().map((l) => ({ label: langName(l), icon: l === now ? "check" : "translate", onPress: () => set(l) })),
  ];
  return (
    <>
      <Btn small={small} kind="ghost" icon="translate" label={langName(now)} a11y={`${t("language.switch")}: ${langName(now)}`} onPress={() => setOpen(true)} />
      <Menu open={open} onClose={() => setOpen(false)} items={items} title={t("language.switch")} />
    </>
  );
}
