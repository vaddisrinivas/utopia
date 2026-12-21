import type { A2uiFunction } from "./expressions";
import { basicFunctions } from "./functions";
import { BASIC_CATALOG_ID } from "./types";

/** Renderer-independent description of a catalog: which component types and functions it provides. */
export type CatalogSpec = Readonly<{
  id: string;
  components: ReadonlySet<string>;
  functions: Readonly<Record<string, A2uiFunction>>;
}>;

export const BASIC_COMPONENT_TYPES = [
  "Text", "Image", "Icon", "Video", "AudioPlayer", "Row", "Column", "List", "Card",
  "Tabs", "Modal", "Divider", "Button", "TextField", "CheckBox", "ChoicePicker", "Slider", "DateTimeInput",
] as const;
export type BasicComponentType = (typeof BASIC_COMPONENT_TYPES)[number];

export const basicCatalogSpec: CatalogSpec = {
  id: BASIC_CATALOG_ID,
  components: new Set(BASIC_COMPONENT_TYPES),
  functions: basicFunctions,
};
