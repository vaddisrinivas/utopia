// The one message pair between the app and the editor bundle (packages/editor/web.tsx): the app tells it which pages `[[` may link to; it tells the app which page a mention opened.
import { BridgeExtension } from "@10play/tentap-editor";

import { EDGE, HEIGHT, OPEN, PAGES, type PageRef } from "./protocol";
/** The app side of the bridge; `open` runs when a page mention in the editor is tapped. */
export const appBridge = (open: (id: string) => void, edge?: (dir: "prev" | "next") => void, height?: (px: number) => void) =>
  new BridgeExtension<object, { setPages: (pages: PageRef[]) => void }, { type: string; payload?: unknown }>({
    forceName: "utopia",
    onEditorMessage: (m) => (m.type === OPEN ? (open(String(m.payload)), true) : m.type === EDGE ? (edge?.(m.payload as "prev" | "next"), true) : m.type === HEIGHT ? (height?.(Number(m.payload)), true) : false),
    extendEditorInstance: (send) => ({ setPages: (pages) => send({ type: PAGES, payload: pages }) }),
  });
