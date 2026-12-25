// Importing this registers every extension (ADR 0091). One line per file in components/; the renderer catalog imports it once.
import "./components/form";
import "./components/widgetGrid";
import "./components/tile";
import "./components/fill";
import "./components/doc";
import "./components/widgets";
export { components, layouts, layoutFor, renderers, defineComponent, defineLayout } from "./registry";
export { frameCatalog } from "./components/doc/frame";
