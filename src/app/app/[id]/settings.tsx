// /app/<id>/settings: one page for everything about one app (ADR 0029): the system app `appsettings`, on this app.
import { Stack, useLocalSearchParams } from "expo-router";
import { AppPage } from "../../../renderer/AppView";
import { SysApp } from "../../../shell/sys";
import { library } from "../../../../packages/device/device";
import { nm, w } from "../../../shell/strings/localize";

export default function AppSettingsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <>
      <Stack.Screen options={{ title: w("{name} settings", { name: nm(library.get(id), id) }) }} />
      <AppPage contentContainerStyle={{ paddingBottom: 60 }} keyboardShouldPersistTaps="handled"><SysApp id="appsettings" params={{ id }} /></AppPage>
    </>
  );
}
