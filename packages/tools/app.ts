import { slug as slugOf } from "@utopia/util/text";
const slug = (id: string) => `tool-${slugOf(id)}`;
import { CATALOG_ID, type UtopiaPackage } from "@utopia/runtime/package";
import type { Field, Group, ToolInfo } from "./kit";
import list from "./list.json";

const LOOK: Record<Group, [string, string]> = {
  text: ["🔤", "#6d8bff"], data: ["🧮", "#22b8a6"], dev: ["🛠️", "#8b7bff"], encode: ["🔣", "#4fb3ff"], crypto: ["🔐", "#e0627a"], number: ["🔢", "#f0a43a"], time: ["⏱️", "#3cc47c"],
  image: ["🖼️", "#ff7a59"], pdf: ["📄", "#e5484d"], files: ["🗂️", "#9aa5b1"], audio: ["🎚️", "#c069ff"], design: ["🎨", "#ff5fa2"], business: ["💼", "#2f9e72"], network: ["🌐", "#3a8dde"],
};
const label = (f: Field) => f.label ?? f.name.replace(/[-_]/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** Where a field's value is kept: a password or key only until the app closes (/$session is never saved or synced). */
const at = (f: Field) => `/${f.kind === "secret" ? "$session" : "in"}/${f.name}`;

/** A tool becomes an ordinary Utopia app: a form from its inputs, a Run button, the result with Copy / Share. */
export function toolApp(t: ToolInfo): UtopiaPackage {
  const [icon, color] = LOOK[t.group], files = t.in.some((f) => f.kind === "file" || f.kind === "files"), secrets = t.in.filter((f) => f.kind === "secret");
  const comps: Record<string, unknown>[] = [], kids: string[] = [], add = (c: Record<string, unknown>, top = true) => (comps.push(c), top && kids.push(String(c.id)));
  const txt = (id: string, text: unknown) => add({ id, component: "Text", text }, false);
  const btn = (id: string, text: string, event: string, primary = false, context?: object) => (txt(`${id}_t`, text), add({ id, component: "Button", child: `${id}_t`, action: { event: { name: event, ...(context && { context }) } }, ...(primary && { variant: "primary" }) }, false), id);
  const data: Record<string, unknown> = {};

  add({ id: "title", component: "Text", text: `# ${icon} ${t.name}` });
  if (t.summary) add({ id: "about", component: "Text", text: t.summary });
  t.in.forEach((f, n) => {
    const id = `f${n}`, path = { "@path": at(f) };
    if (f.value !== undefined) data[f.name] = f.kind === "choice" ? [f.value] : f.value;
    if (f.kind === "choice") add({ id, component: "ChoicePicker", label: label(f), displayStyle: "chips", variant: "mutuallyExclusive", value: path, options: (f.options ?? []).map((o) => ({ label: o, value: o })) });
    else if (f.kind === "bool") add({ id, component: "CheckBox", label: label(f), value: path });
    else if (f.kind === "file" || f.kind === "files")
      add({ id, component: "Row", children: [btn(`${id}_b`, `Choose ${label(f).toLowerCase()}`, "pick", false, { field: f.name }), (txt(`${id}_n`, { "@path": `/in/${f.name}/name` }), `${id}_n`)], align: "center" });
    else add({ id, component: "TextField", label: label(f), value: path, variant: f.kind === "long" ? "longText" : f.kind === "number" ? "number" : f.kind === "secret" ? "obscured" : "shortText", ...(f.hint && { placeholder: f.hint }) });
  });
  add({ id: "run", component: "Row", children: [btn("go", "Run", "run", true), btn("clear", "Clear", "clear")] });
  add({ id: "out_card", component: "Card", child: "out_col" });
  add({ id: "out_col", component: "Column", children: ["out", "out_files", "out_row"] }, false);
  txt("out", { "@path": "/out/text" });
  add({ id: "out_files", component: "List", children: { componentId: "out_file", path: "/out/files" } }, false);
  add({ id: "out_file", component: "Media", url: { "@path": "uri" }, title: { "@path": "name" } }, false);
  add({ id: "out_row", component: "Row", children: [btn("copy", "Copy", "copy"), btn("share", "Share", "share")] }, false);

  return {
    name: t.name,
    description: t.summary || t.name,
    utopia: {
      v: 1, id: slug(t.id), icon, color, category: "Tools", permissions: files ? ["files", "share"] : ["share"],
      actions: {
        run: [{ set: "/out", to: { text: "Running…", files: [] } }, { native: "tool", args: { id: t.id, input: secrets.length ? Object.fromEntries(t.in.map((f) => [f.name, { "@path": at(f) }])) : { "@path": "/in" } }, into: "/out" }],
        clear: [{ set: "/out", to: { text: "", files: [] } }, ...secrets.map((f) => ({ set: at(f), to: "" }))],
        ...(files && { pick: [{ native: "pickFile", into: "/in/${/$event/field}" }] }),
        copy: [{ native: "clipboard", args: { "@path": "/out/text" } }, { toast: "Copied" }],
        share: [{ native: "shareFile", args: { "@path": "/out" } }],
      },
    },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { in: data, out: { text: "", files: [] }, ...(secrets.length && { $session: Object.fromEntries(secrets.map((f) => [f.name, ""])) }) }, components: [{ id: "root", component: "Column", children: kids }, ...comps] } }],
  } as unknown as UtopiaPackage;
}

let apps: UtopiaPackage[] | undefined;
/** One app per tool, built on first use from the list (no tool code loads for this). */
export const toolApps = () => (apps ??= (list as ToolInfo[]).map(toolApp));
export { isToolApp, refreshToolApps } from "@utopia/runtime/toolhost";
