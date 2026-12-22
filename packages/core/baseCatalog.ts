import { createContext } from "react";
import type { HostInstance } from "react-native";
import type { RendererCatalog } from "./Surface";

// The renderer catalog AppView draws with is not imported by core: the composition root (src/shell/catalogs.ts) installs it (ADR 0110), the way it installs the host (ADR 0096).
const G = globalThis as { __utopiaCatalog?: RendererCatalog };
export const setBaseCatalog = (c: RendererCatalog) => void (G.__utopiaCatalog = c);
export const baseCatalog = (): RendererCatalog => G.__utopiaCatalog ?? (() => { throw new Error("renderer catalog not installed: import src/shell/catalogs in the composition root"); })(); // error-ok: composition-root programming error, not a user message

/** The app screen's scroller (AppPage): where it's scrolled to and how tall it is, the view its content sits in, and news of either changing (`true`: a layout). */
export type Page = { at(): { y: number; h: number }; content(): HostInstance | null; on(f: (layout: boolean) => void): () => void };
/** Set inside AppPage: a long List there renders only the rows near the screen. */
export const VirtualPage = createContext<Page | null>(null);
