// A remote on Android TV and Apple TV (ADR 0034, 0055): react-native-tvos moves focus natively (Android's focus search, tvOS's focus engine), so only what JavaScript
// must know is here: the remote's buttons as our seven keys, and a focus guide around the screen so focus can cross the gaps between controls. tvKeys.web.ts has the web's.
import { router } from "expo-router";
import { createElement, type ReactNode } from "react";
import * as RN from "react-native";
import { isTV, type TvKey } from "../../packages/device/tv";

type Guide = (p: { children?: ReactNode; style?: object; autoFocus?: boolean }) => ReactNode;
// Only react-native-tvos has this component (a phone's stock react-native has none), so it is read off the module, not imported.
const { TVFocusGuideView } = RN as unknown as { TVFocusGuideView?: Guide };

/** One remote key: Back goes back, the rest are the system's focus engine's own. */
export const tvKey = (k: TvKey) => void (k === "back" && router.canGoBack() && router.back());

/** Starts listening; returns a stop function. Nothing to install: react-native-tvos moves focus natively, Select presses, and Menu (Apple TV) or Back (Android TV) reach expo-router through the back handler. */
export const installTV = (): (() => void) => () => undefined;

/** The screen's focus guide on a TV (react-native-tvos): focus lands on the first control and moves across gaps. Anywhere else it is the children as they are. */
export const TVRoot = ({ children }: { children: ReactNode }): ReactNode => (isTV() && TVFocusGuideView ? createElement(TVFocusGuideView, { style: { flex: 1 }, autoFocus: true }, children) : children);
