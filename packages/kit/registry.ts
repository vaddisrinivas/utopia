// The extension registry (ADR 0091): where a component or a layout lives when it is not a core primitive.
// The renderer catalog (src/renderer/utopiaCatalog.tsx) spreads `components` after its built-ins; a Row/Column asks `layoutFor` before drawing itself.
// Nothing here imports the renderer, so core can import it; each entry's file imports what it needs.
import type { ComponentType, ReactElement } from "react";

/** The props a registered renderer takes: its definition and the node api (the same shape as src/renderer/Surface's ComponentRenderer). */
export type KitProps = { def: Record<string, any>; node: any };
export type KitRenderer = (p: KitProps) => ReactElement | null;
/** JSON Schema (draft 2020-12 subset) of a component's own props: the contract an app and the editor check against. */
export type PropsSchema = { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean };
export type KitComponent = { name: string; doc: string; props: PropsSchema; render: KitRenderer };
/** A layout takes over a Row or Column when `match` says so (the add/edit form is one). */
export type KitLayout = { name: string; kind: "Row" | "Column"; match: (node: any, ids: unknown[]) => boolean; render: ComponentType<{ node: any; ids: unknown[] }> };

export const components: Record<string, KitComponent> = {};
export const layouts: KitLayout[] = [];

export const defineComponent = (c: KitComponent) => { components[c.name] = c; return c; };
export const defineLayout = (l: KitLayout) => { layouts.push(l); return l; };
/** The layout that takes over this Row/Column, if any. */
export const layoutFor = (kind: "Row" | "Column", node: unknown, ids: unknown[]) => layouts.find((l) => l.kind === kind && l.match(node, ids));
/** Renderers by component name, for the catalog. */
export const renderers = (): Record<string, KitRenderer> => Object.fromEntries(Object.values(components).map((c) => [c.name, c.render]));
