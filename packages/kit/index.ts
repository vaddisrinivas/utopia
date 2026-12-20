// Importing this registers every extension (ADR 0091). One line per file in components/; the renderer catalog imports it once.
import "./components/form";
import "./components/widgetGrid";
import "./components/tile";
export { components, layouts, layoutFor, renderers, defineComponent, defineLayout } from "./registry";
