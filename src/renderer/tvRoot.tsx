// The screen's focus guide on a TV (ADR 0076: a frame, so the renderer draws it, not the shell).
import type { ReactNode } from "react";
import * as RN from "react-native";
import { isTV } from "../../packages/device/tv";

type Guide = (p: { children?: ReactNode; style?: object; autoFocus?: boolean }) => ReactNode;
// Only react-native-tvos has this component (a phone's stock react-native has none), so it is read off the module, not imported.
const { TVFocusGuideView } = RN as unknown as { TVFocusGuideView?: Guide };
/** The screen's focus guide on a TV (react-native-tvos): focus lands on the first control and moves across gaps. Anywhere else it is the children as they are. */
export const TVRoot = ({ children }: { children: ReactNode }) => (isTV() && TVFocusGuideView ? <TVFocusGuideView style={{ flex: 1 }} autoFocus>{children}</TVFocusGuideView> : <>{children}</>);
