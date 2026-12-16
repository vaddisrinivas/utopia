// The block editor on first use (P1): Tiptap, ProseMirror and 10tap-editor are ~1.5 MB and only a document opens them, so the start-up bundle does not carry them.
import { Suspense, lazy, type ComponentProps, type ComponentType } from "react";
import type { BlockEditor as Editor, RichEditor as Rich } from "./richEditor";
import type { ComponentRenderer } from "./Surface";

const Block = lazy(() => import("./richEditor").then((m) => ({ default: m.BlockEditor as ComponentType<ComponentProps<typeof Editor>> })));
const Renderer = lazy(() => import("./richEditor").then((m) => ({ default: m.RichEditor as ComponentType<ComponentProps<typeof Rich>> })));
export const BlockEditor = (p: ComponentProps<typeof Editor>) => <Suspense fallback={null}><Block {...p} /></Suspense>;
export const RichEditor: ComponentRenderer = (p) => <Suspense fallback={null}><Renderer {...p} /></Suspense>;
