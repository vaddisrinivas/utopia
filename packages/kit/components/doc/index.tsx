// The Notion-style document and database components (ADR 0079 moved them out of core; ADR 0110): registered, not imported, by the renderer.
import { defineComponent, type KitRenderer } from "../../registry";
import { DOC_RENDERERS } from "./views";

for (const [name, render] of Object.entries(DOC_RENDERERS)) {
  defineComponent({ name, doc: `${name}: document or database view (Notion model).`, props: { type: "object", properties: {} }, render: render as unknown as KitRenderer });
}
