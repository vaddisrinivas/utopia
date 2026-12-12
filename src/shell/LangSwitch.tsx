import { router } from "expo-router";
import { IconBtn } from "../renderer/ui";
import { LANG_KEY, languages, t } from "./strings";

const SEEN = "utopia:langSeen"; // set once Home has been left: the first-run globe has had its turn
/** The globe is for someone who may want another language: on first run, and after a language has been chosen (to change it back). Otherwise Settings → Language is the place, and the device's language already applies. */
export const showGlobe = () => languages().length > 1 && (!globalThis.localStorage?.getItem(SEEN) || !!globalThis.localStorage?.getItem(LANG_KEY));
export const seenGlobe = () => globalThis.localStorage?.setItem(SEEN, "1");

/** A small globe in Home's top bar that opens Settings → Language, where the choice, Match device and language packs are. */
export const LangGlobe = () => showGlobe() ? <IconBtn icon="translate" label={t("language.switch")} onPress={() => router.push("/settings/language" as never)} /> : null;
