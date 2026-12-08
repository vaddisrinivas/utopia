import { router } from "expo-router";
import { Btn, Muted } from "../../renderer/ui";
import { WHILE_OPEN } from "../../utopia/schedule";
import { t } from "../strings";

/** The way to Your data: what apps share, and which may join workflows; and when schedules and timed rules run on this device. */
export const DataLink = () => <><Btn icon="account-tree" label={t("data.link")} onPress={() => router.push("/data")} /><Muted>{WHILE_OPEN}</Muted></>;
