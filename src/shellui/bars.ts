// Which bar shows for a route in this window: the sidebar or the bottom tab bar (drawn in ./frames).
import { useShellClass, type WindowClass } from "@utopia/core/layout";
import { layoutOf } from "../shell/bootstrap";
import { allowed } from "../shell/sys/navbar";

const ORDER: WindowClass[] = ["compact", "medium", "expanded"];
const LAYOUT = layoutOf() as { side: { from: WindowClass } | null; bottom: { to: WindowClass } | null }; // the device class's bootstrap says (ADR 0076)
const at = (c: WindowClass) => ORDER.indexOf(c);
/** Whether the sidebar shows for this route in this window (the Stack's home button and pages ask too). */
export const useRail = (path: string) => { const cls = useShellClass(); return allowed(path).side && !!LAYOUT.side && at(cls) >= at(LAYOUT.side.from); };
/** Whether the bottom tab bar shows: a tab root then needs no Home button of its own. */
export const useTabs = (path: string) => { const cls = useShellClass(); return allowed(path).bottom && !!LAYOUT.bottom && at(cls) <= at(LAYOUT.bottom.to); };
