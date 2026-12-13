import { Stack } from "expo-router";
import { AppPage } from "../../renderer/AppView";
import { SysApp } from "../../shell/sys";
import { t } from "../../shell/strings";

/** Settings: the system app `sections` (apps/system/sections.utopia.json): a search box over short rows, grouped. Each row opens its section on its own page, /settings/<id>. */
export default function Settings() {
  return (
    <>
      <Stack.Screen options={{ title: t("settings.title") }} />
      <AppPage contentContainerStyle={{ paddingBottom: 60 }} keyboardShouldPersistTaps="handled"><SysApp id="sections" /></AppPage>
    </>
  );
}
