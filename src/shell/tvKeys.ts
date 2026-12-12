// A remote on Android TV: the system's own focus search moves between controls and the ring is drawn natively (modules/utopia-voice), so nothing to install here (tvKeys.web.ts has the web's).
import { router } from "expo-router";
import type { TvKey } from "../utopia/tv";

/** Starts listening; returns a stop function. */
export const installTV = (): (() => void) => () => undefined;
/** One remote key from a phone acting as the remote. Only Back reaches the screen from JavaScript; the arrows need the native side (a gap in docs/decisions/0034-tv.md). */
export const tvKey = (k: TvKey) => void (k === "back" && router.canGoBack() && router.back());
