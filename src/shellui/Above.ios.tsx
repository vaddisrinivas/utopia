import { FullWindowOverlay } from "react-native-screens";
import type { ReactNode } from "react";
/** Above everything on screen (Above.tsx). iOS shows one dialog per screen, so a second would not come up over an open sheet: this is the window's own top layer. */
export const Above = ({ children }: { children: ReactNode; leave: () => void }) => <FullWindowOverlay>{children}</FullWindowOverlay>;
