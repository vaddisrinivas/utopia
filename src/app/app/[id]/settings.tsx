// /app/<id>/settings: one page for everything about one app (ADR 0029). `?section=people` opens scrolled to a section.
import { useLocalSearchParams } from "expo-router";
import { AppSettings } from "../../../shell/AppSettings";

export default function AppSettingsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AppSettings id={id} />;
}
