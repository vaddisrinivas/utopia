import type { ReactNode } from "react";

/** Web has no Share menu intake (an installed PWA could add a share_target to /share later). */
export const ShareRoot = ({ children }: { children: ReactNode }) => <>{children}</>;
