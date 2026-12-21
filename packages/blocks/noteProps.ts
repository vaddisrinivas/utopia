// Custom properties of a note (FIX3-props): `row.props` is a list of { name, type, value, options? }, saved with the note row so they sync with it. Values are strings ("true"/"" for a checkbox).
export const PROP_TYPES = [{ type: "text", label: "Text" }, { type: "number", label: "Number" }, { type: "date", label: "Date" }, { type: "checkbox", label: "Checkbox" }, { type: "select", label: "Select" }, { type: "url", label: "URL" }] as const;
export type PropType = (typeof PROP_TYPES)[number]["type"];
export type Prop = { name: string; type: PropType; value: string; options?: string[] };

const split = (s: string) => [...new Set(s.split(",").map((x) => x.trim()).filter(Boolean))];
/** Adds a property; a blank or duplicate name (any case) is ignored. A select keeps its comma-separated options. */
export const addProp = (ps: Prop[] | undefined, name: string, type: PropType, options = ""): Prop[] => {
  const n = name.trim(), list = ps ?? [];
  return !n || list.some((p) => p.name.toLowerCase() === n.toLowerCase()) ? list : [...list, type === "select" ? { name: n, type, value: "", options: split(options) } : { name: n, type, value: "" }];
};
export const setProp = (ps: Prop[] | undefined, at: number, value: string): Prop[] => (ps ?? []).map((p, i) => (i === at ? { ...p, value } : p));
export const removeProp = (ps: Prop[] | undefined, at: number): Prop[] => (ps ?? []).filter((_, i) => i !== at);
