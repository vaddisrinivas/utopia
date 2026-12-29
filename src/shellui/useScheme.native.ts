import { reloadAppAsync } from "expo";
import { clearInitialURL } from "expo-linking";
import { useEffect } from "react";
import { Appearance, AppState, TextInput } from "react-native";
import { endedWell } from "@utopia/native/updates";
import { acting } from "@utopia/runtime/runtime";
import { theme, THEME_KEY } from "@utopia/theme/theme";
import { holding } from "@utopia/util/held";
import { ls } from "@utopia/util/store";
import { saveUnsaved } from "@utopia/util/typed";

const AT = "utopia:schemeAt", SETTLE = 600; // ms: iOS turns the scheme over and back while it takes the app switcher's pictures
const follows = () => !["light", "dark"].includes(ls().getItem(THEME_KEY) ?? "");
/** What a restart would cut off: any page but Home (a form, a sheet, a game), something being typed, an action still running, what an app holds (a recording, music, a Bluetooth link). */
const busy = (path: string) => path !== "/" || acting() || holding() || !!TextInput.State.currentlyFocusedInput?.();

/** A phone that goes dark or light while Utopia is open: colours are read once as it starts, so it starts again the next time Home is on screen and nothing is running. */
export function useScheme(path: string) {
  useEffect(() => {
    let late: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      clearTimeout(late);
      const due = () => { const now = Appearance.getColorScheme(); return AppState.currentState === "active" && follows() && (now === "dark" || now === "light") && now !== theme.mode && !busy(path); };
      late = setTimeout(async () => {
        if (!due() || Date.now() - Number(ls().getItem(AT)) < 60_000) return; // a phone that says one thing at the start and another after it must not start Utopia over and over
        await saveUnsaved();
        if (!due()) return; // saving can take seconds
        clearInitialURL(); // a link that once started Utopia would be opened again
        ls().setItem(AT, String(Date.now()));
        endedWell();
        await reloadAppAsync("Light or dark").catch(() => undefined);
      }, SETTLE);
    };
    look(); // back on Home after a change that came elsewhere
    const subs = [Appearance.addChangeListener(look), AppState.addEventListener("change", look)];
    return () => { clearTimeout(late); subs.forEach((s) => s.remove()); };
  }, [path]);
}
