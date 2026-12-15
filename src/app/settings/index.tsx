import { Stack } from "expo-router";
import { AppPage } from "../../renderer/AppView";
import { SettingsFrame, useSplit } from "../../shell/settings/Frame";
import { SysApp } from "../../shell/sys";
import { t } from "../../shell/strings";

/** Settings, level 1: the system app `sections` (apps/system/sections.utopia.json): a search box over the groups. A wide window opens the first group beside the column of groups. */
export default function Settings() {
  const split = useSplit();
  return (
    <>
      <Stack.Screen options={{ title: t("settings.title") }} />
      <SettingsFrame group="you">
        <AppPage contentContainerStyle={{ paddingBottom: 60, width: "100%", maxWidth: 760, alignSelf: "flex-start" }} keyboardShouldPersistTaps="handled"><SysApp id="sections" params={split ? { group: "you" } : {}} /></AppPage>
      </SettingsFrame>
    </>
  );
}
