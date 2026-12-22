import { schemaUrl } from "@utopia/util/brand";
// Notion catalog for A2UI (ADR 0073): data only, in the shape of spec/a2ui-v1.0/basic_catalog.json entries.
// The renderer lanes (R3/R4) implement these component types; nothing here renders.
export const NOTION_CATALOG_ID = `${schemaUrl().split("/contracts/")[0]}/contracts/a2ui/notion/v1/catalog.json`;

const dyn = (d: string) => ({ $ref: "common_types.json#/$defs/DynamicString", description: d });
const dynB = (d: string) => ({ $ref: "common_types.json#/$defs/DynamicBoolean", description: d });
const dynL = (d: string) => ({ $ref: "common_types.json#/$defs/ChildList", description: d });
const richText = { type: "array", description: "Notion rich_text verbatim: [{type:'text'|'mention'|'equation', annotations, plain_text, href, ...}] or a data binding to one.", items: { type: "object" } };
const comp = (name: string, description: string, properties: Record<string, unknown>, required: string[] = []) =>
  ({ type: "object", description, properties: { component: { const: name }, ...properties }, required: ["component", ...required] });
const dbRef = { type: "object", description: "Data-model path of the database {schema, rows} (Notion database + page objects).", properties: { path: { type: "string" } }, required: ["path"] };
const view = (name: string, description: string, extra: Record<string, unknown> = {}, required: string[] = []) =>
  comp(name, description, {
    database: dbRef,
    properties: { type: "array", items: { type: "string" }, description: "Property names shown, in order; default all." },
    filter: { type: "object", description: "Notion filter object, verbatim." },
    sorts: { type: "array", items: { type: "object" }, description: "Notion sorts, verbatim." },
    onOpenRow: { type: "object", description: "Action fired with the row page id." },
    ...extra,
  }, ["database", ...required]);

export const notionCatalog = {
  catalogId: NOTION_CATALOG_ID,
  title: "Utopia Notion catalog",
  description: "Notion-shaped blocks and database views as A2UI components. Used with the basic catalog (Text, CheckBox, Image, Divider, Row, Column, List).",
  components: {
    RichText: comp("RichText", "Notion rich_text rendered with annotations and links; variant picks the block style.", {
      richText, variant: { enum: ["paragraph", "heading_1", "heading_2", "heading_3", "bulleted_list_item", "numbered_list_item"], default: "paragraph" },
      children: dynL("Nested blocks (list item children)."),
      listNumber: { type: "integer", description: "A numbered item's place in its run of numbered siblings (restarts after any other block)." }, listDepth: { type: "integer", description: "Nesting depth: 1. a. i. by depth." },
    }, ["richText"]),
    Toggle: comp("Toggle", "Collapsible block: rich text header, children shown when open.", { richText, open: dynB("Open state."), children: dynL("Hidden content.") }, ["richText"]),
    Callout: comp("Callout", "Highlighted block with an icon.", { richText, icon: { type: "object", description: "Notion emoji or file icon, verbatim." }, color: dyn("Notion color name."), children: dynL("Nested blocks.") }, ["richText"]),
    Quote: comp("Quote", "Block quote.", { richText, children: dynL("Nested blocks.") }, ["richText"]),
    Code: comp("Code", "Code block with a language label.", { richText, language: dyn("Notion language name."), caption: richText }, ["richText"]),
    Equation: comp("Equation", "Block equation (KaTeX expression).", { expression: dyn("KaTeX source.") }, ["expression"]),
    NotionBlock: comp("NotionBlock", "Fallback for a block type this catalog lacks: shows a placeholder, carries the block verbatim under notion.", { blockType: dyn("Original Notion block type."), children: dynL("Nested blocks.") }, ["blockType"]),
    TableView: view("TableView", "Rows and property columns; cells edit by property type.", {
      editable: dynB("Cells edit in place by property type (select cells ask `onPick`)."), onSort: { type: "object", description: "Action fired with the column name (`/$value`) when a header is clicked." },
      onPick: { type: "object", description: "Action fired (row scope, `/$value` the property name) for a select, status or multi-select cell." }, scroll: { type: "object", description: "Data binding of the scroll offset; the rows start there again when `scrollKey` changes." }, scrollKey: dyn("A value whose change restarts the rows at `scroll` (the active view)."),
    }),
    BoardView: view("BoardView", "Kanban columns grouped by a select or status property; drag changes the value.", { groupBy: { type: "string", description: "select/status property name." } }, ["groupBy"]),
    CalendarView: view("CalendarView", "Month grid; rows placed by a date property.", { dateProperty: { type: "string" } }, ["dateProperty"]),
    GalleryView: view("GalleryView", "Cards with a cover from a files property or page cover.", { coverProperty: { type: "string" }, cardSize: { enum: ["small", "medium", "large"], default: "medium" } }),
    ListView: view("ListView", "Compact one-line rows (title plus a few properties)."),
    TimelineView: view("TimelineView", "Bars over time from a date range property.", { dateProperty: { type: "string", description: "date property with start and end." } }, ["dateProperty"]),
    ChartView: view("ChartView", "Bar, line or pie of an aggregate over a property.", {
      chartType: { enum: ["bar", "line", "pie"] }, groupBy: { type: "string" }, aggregate: { enum: ["count", "sum", "average", "min", "max"], default: "count" }, valueProperty: { type: "string" },
    }, ["chartType", "groupBy"]),
    RichEditor: comp("RichEditor", "A page of blocks you write in (Tiptap in one bundle on every platform): slash menu, markdown shortcuts, nesting, drag handles, undo, [[ and @ page links. Edits write the block array back.", {
      blocks: { type: "object", description: "Data binding of the Notion block array (a page's children)." },
      pages: { type: "object", description: "Optional binding of [{id, title}] for [[ and @ page links." }, readOnly: dynB("Show without editing."),
      onOpenPage: { type: "object", description: "Action fired with a mentioned page's id." }, label: dyn("Accessible name."),
    }, ["blocks"]),
    DocPage: comp("DocPage", "One document of a list as a page: a big editable title, an optional icon and cover, property rows that show once they hold something, then the block editor. The note is the row of `list` whose id is `note`; its blocks are the row's `children` (a note with only Markdown `body` turns into blocks when first opened).", {
      list: { type: "string", description: "Data path of the list of notes, e.g. /pages." }, note: dyn("The open note's id."), onOpenPage: { type: "object", description: "Action fired with a mentioned note's id." },
    }, ["list", "note"]),
    Tree: comp("Tree", "The rows as an outline (a sidebar): Favourites, then pages with sub-pages nested under their parent; a caret folds, + adds a page inside. `list` is the data path of the notes (each row has id, title, icon, parent, pinned); `onOpen` and `onAdd` are actions whose context reads the row.", {
      list: { type: "string" }, selected: dyn("The open note's id."), onOpen: { type: "object" }, onAdd: { type: "object" },
    }, ["list", "onOpen"]),
    DatabasePage: comp("DatabasePage", "A database with view tabs, filter, sort, inline cell editing, add/rename/remove property, add row and a side peek that edits a row and its page.", {
      database: dbRef, views: { type: "array", description: "Views [{id, name, type, filter, sorts, groupBy, dateProperty, properties}] (static, or a data binding written back).", items: { type: "object" } },
      view: dyn("Id of the view shown first."), title: dyn("Heading (full-page databases)."), inline: dynB("Inline in a page: no heading."), pages: { type: "object", description: "Optional binding of [{id, title, blocks}] for mentions in row pages." },
    }, ["database"]),
    RecordView: comp("RecordView", "One row of a database as a page: an editable title, its properties, then its content blocks.", {
      database: dbRef, rowId: dyn("Id of the row shown."), pages: { type: "object", description: "Optional binding of [{id, title}] for mentions." }, onPick: { type: "object", description: "Action fired (`/$value` the property name) for a select cell." },
    }, ["database", "rowId"]),
    Embed: comp("Embed", "Another app or one of its views (linked database / synced block); renders that app's surface in place, live.", {
      app: { type: "string", description: "App id." }, view: { type: "string", description: "Optional view component id inside that app; whole app if omitted." },
      database: { type: "object", description: "Optional override binding, as for the views.", properties: { path: { type: "string" } } },
    }, ["app"]),
  },
} as const;

export type NotionComponentType = keyof typeof notionCatalog.components;
export const NOTION_COMPONENT_TYPES = Object.keys(notionCatalog.components) as NotionComponentType[];
