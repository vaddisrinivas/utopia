// A remote on Android TV and Apple TV (ADR 0034, 0055): react-native-tvos moves focus natively (Android's focus search, tvOS's focus engine), so only what JavaScript
// must know is here: the remote's buttons as our seven keys, and a focus guide around the screen so focus can cross the gaps between controls. tvKeys.web.ts has the web's.
import "../renderer/tvFocus"; // the focus ring: a frame, so the renderer draws it (ADR 0076)
import { router } from "expo-router";
import type { TvKey } from "../../packages/device/tv";


/** One remote key: Back goes back, the rest are the system's focus engine's own. */
export const tvKey = (k: TvKey) => void (k === "back" && router.canGoBack() && router.back());

/** Starts listening; returns a stop function. Nothing to install: react-native-tvos moves focus natively, Select presses, and Menu (Apple TV) or Back (Android TV) reach expo-router through the back handler. */
export const installTV = (): (() => void) => () => undefined;

export { TVRoot } from "../renderer/tvRoot"; // the focus guide is a frame: the renderer draws it (ADR 0076)
