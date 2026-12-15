import { Stack, useLocalSearchParams } from "expo-router";
import { AppPage } from "../../../renderer/AppView";
import { Empty } from "../../../renderer/ui";
import { CATEGORIES } from "../../../shell/settings/catalog";
import { SettingsFrame } from "../../../shell/settings/Frame";
import { SysApp } from "../../../shell/sys";
import { t } from "../../../shell/strings";

/** Settings, level 2: one group's sections (`/settings/g/<group>`), from the same system app. */
export default function SettingsGroup() {
  const { id } = useLocalSearchParams<{ id: string }>(), g = CATEGORIES.find((x) => x.id === id);
  if (!g) return <><Stack.Screen options={{ title: t("settings.title") }} /><Empty icon="magnify-close" title={t("settings.none", { q: String(id) })} /></>;
  return (
    <>
      <Stack.Screen options={{ title: t(g.title) }} />
      <SettingsFrame group={g.id}>
        <AppPage contentContainerStyle={{ paddingBottom: 60, width: "100%", maxWidth: 760, alignSelf: "flex-start" }} keyboardShouldPersistTaps="handled"><SysApp id="sections" params={{ group: g.id }} /></AppPage>
      </SettingsFrame>
    </>
  );
}
