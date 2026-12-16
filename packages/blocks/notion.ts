// Notion API JSON shapes (exact field names), the subset ADR 0073 names. Pure types, no runtime.

export type NotionColor =
  | "default" | "gray" | "brown" | "orange" | "yellow" | "green" | "blue" | "purple" | "pink" | "red"
  | `${"gray" | "brown" | "orange" | "yellow" | "green" | "blue" | "purple" | "pink" | "red"}_background`;

export type Annotations = { bold: boolean; italic: boolean; strikethrough: boolean; underline: boolean; code: boolean; color: NotionColor };
type RichTextBase = { annotations?: Annotations; plain_text?: string; href?: string | null };
export type RichTextItem =
  | (RichTextBase & { type: "text"; text: { content: string; link: { url: string } | null } })
  | (RichTextBase & { type: "mention"; mention: { type: string; [k: string]: unknown } })
  | (RichTextBase & { type: "equation"; equation: { expression: string } });
export type RichText = RichTextItem[];

export type NotionFile =
  | { type: "external"; external: { url: string }; name?: string; caption?: RichText }
  | { type: "file"; file: { url: string; expiry_time?: string }; name?: string; caption?: RichText };
export type Emoji = { type: "emoji"; emoji: string };
export type PartialUser = { object: "user"; id: string };
export type User = PartialUser & { type?: "person" | "bot"; name?: string; avatar_url?: string | null; person?: { email?: string }; bot?: Record<string, unknown> };
export type Parent =
  | { type: "workspace"; workspace: true } | { type: "page_id"; page_id: string }
  | { type: "database_id"; database_id: string } | { type: "block_id"; block_id: string } | { type: "data_source_id"; data_source_id: string; database_id?: string };

// ---- blocks ----
export type BlockBase = {
  object: "block"; id: string; parent?: Parent; created_time?: string; last_edited_time?: string;
  created_by?: PartialUser; last_edited_by?: PartialUser; has_children?: boolean; archived?: boolean; in_trash?: boolean;
  /** Tree convention used by exports and this package: nested child blocks. */
  children?: Block[];
};
type Rt = { rich_text: RichText; color?: NotionColor };
export type Block = BlockBase & (
  | { type: "paragraph"; paragraph: Rt }
  | { type: "heading_1"; heading_1: Rt & { is_toggleable?: boolean } }
  | { type: "heading_2"; heading_2: Rt & { is_toggleable?: boolean } }
  | { type: "heading_3"; heading_3: Rt & { is_toggleable?: boolean } }
  | { type: "bulleted_list_item"; bulleted_list_item: Rt }
  | { type: "numbered_list_item"; numbered_list_item: Rt }
  | { type: "to_do"; to_do: Rt & { checked: boolean } }
  | { type: "toggle"; toggle: Rt }
  | { type: "quote"; quote: Rt }
  | { type: "callout"; callout: Rt & { icon?: Emoji | NotionFile | null } }
  | { type: "code"; code: { rich_text: RichText; language: string; caption?: RichText } }
  | { type: "equation"; equation: { expression: string } }
  | { type: "divider"; divider: Record<string, never> }
  | { type: "image"; image: NotionFile }
  | { type: "column_list"; column_list: Record<string, never> }
  | { type: "column"; column: { width_ratio?: number } }
  | { type: string & {}; [payload: string]: unknown }  // any other block type: kept verbatim
);

// ---- properties: schema (database) and value (page) ----
type SelectOption = { id?: string; name: string; color?: NotionColor };
export type DateValue = { start: string; end: string | null; time_zone: string | null };
export type FormulaValue =
  | { type: "string"; string: string | null } | { type: "number"; number: number | null }
  | { type: "boolean"; boolean: boolean | null } | { type: "date"; date: DateValue | null };
export type RollupValue =
  | { type: "number"; number: number | null; function: string } | { type: "date"; date: DateValue | null; function: string }
  | { type: "array"; array: PropertyValue[]; function: string };

export type PropertyValue = { id?: string } & (
  | { type: "title"; title: RichText } | { type: "rich_text"; rich_text: RichText }
  | { type: "number"; number: number | null }
  | { type: "select"; select: SelectOption | null } | { type: "multi_select"; multi_select: SelectOption[] }
  | { type: "status"; status: SelectOption | null } | { type: "date"; date: DateValue | null }
  | { type: "people"; people: User[] } | { type: "files"; files: NotionFile[] }
  | { type: "checkbox"; checkbox: boolean } | { type: "url"; url: string | null }
  | { type: "email"; email: string | null } | { type: "phone_number"; phone_number: string | null }
  | { type: "formula"; formula: FormulaValue }
  | { type: "relation"; relation: { id: string }[]; has_more?: boolean }
  | { type: "rollup"; rollup: RollupValue }
  | { type: "created_time"; created_time: string } | { type: "last_edited_time"; last_edited_time: string }
);

export type PropertySchema = { id: string; name: string; description?: string | null } & (
  | { type: "title"; title: Record<string, never> } | { type: "rich_text"; rich_text: Record<string, never> }
  | { type: "number"; number: { format: string } }
  | { type: "select"; select: { options: SelectOption[] } } | { type: "multi_select"; multi_select: { options: SelectOption[] } }
  | { type: "status"; status: { options: SelectOption[]; groups: { id?: string; name: string; color?: NotionColor; option_ids: string[] }[] } }
  | { type: "date"; date: Record<string, never> } | { type: "people"; people: Record<string, never> }
  | { type: "files"; files: Record<string, never> } | { type: "checkbox"; checkbox: Record<string, never> }
  | { type: "url"; url: Record<string, never> } | { type: "email"; email: Record<string, never> }
  | { type: "phone_number"; phone_number: Record<string, never> }
  | { type: "formula"; formula: { expression: string } }
  | { type: "relation"; relation: { database_id: string; type?: string; single_property?: Record<string, never>; dual_property?: { synced_property_name?: string; synced_property_id?: string } } }
  | { type: "rollup"; rollup: { relation_property_name: string; relation_property_id?: string; rollup_property_name: string; rollup_property_id?: string; function: string } }
  | { type: "created_time"; created_time: Record<string, never> } | { type: "last_edited_time"; last_edited_time: Record<string, never> }
);
export type PropertyType = PropertySchema["type"];
export const PROPERTY_TYPES: readonly PropertyType[] = [
  "title", "rich_text", "number", "select", "multi_select", "status", "date", "people", "files", "checkbox", "url", "email",
  "phone_number", "formula", "relation", "rollup", "created_time", "last_edited_time",
];

export type Page = {
  object: "page"; id: string; created_time?: string; last_edited_time?: string; created_by?: PartialUser; last_edited_by?: PartialUser;
  archived?: boolean; in_trash?: boolean; icon?: Emoji | NotionFile | null; cover?: NotionFile | null; parent?: Parent;
  properties: Record<string, PropertyValue>; url?: string;
  /** Tree convention: the page's content blocks. */
  children?: Block[];
};
export type Database = {
  object: "database"; id: string; created_time?: string; last_edited_time?: string; title: RichText; description?: RichText;
  icon?: Emoji | NotionFile | null; cover?: NotionFile | null; parent?: Parent; archived?: boolean; in_trash?: boolean; is_inline?: boolean;
  properties: Record<string, PropertySchema>; url?: string;
};
