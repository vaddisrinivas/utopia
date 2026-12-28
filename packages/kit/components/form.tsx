// The add/edit form every generated app shares (surfaces "add" and "edit"): one centred column, sentence-case labels, one action row, nothing shown that does not apply.
// Apps stay flat lists of fields; this reads what each part is and lays them out, so no app needs its own form layout.
import { type ReactNode } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import { isWeb } from "@utopia/util/platform";
import { glyph } from "@utopia/core/kit";
import { FormLabel, InForm } from "./formContext";
import { RichText } from "./richtext";
import type { NodeApi } from "@utopia/core/Surface";
import { theme } from "@utopia/theme/theme";
import { w as tw } from "@utopia/core/host";
import { defineLayout } from "../registry";

const c = theme.color;
type D = Record<string, any>;
const action = (d?: D): string => String(d?.action?.event?.name ?? "");
const bound = (v: unknown): string => JSON.stringify((v as D | undefined)?.["@path"] ?? null);
const UNPHOTO = /^un(photo|pic|image|cover)/; // takes the photo away; "unlock" and "undo" do not
const MARKDOWNISH = /markdown|\*\*|_italic_/i;

/** A form surface: an add/edit screen whose root column holds a Save button. */
const isForm = (node: NodeApi, ids: unknown[]) => node.componentId === "root" && /^(add|edit)$/.test(node.surfaceId) && ids.some((id) => node.kind(id) === "Button" && action(node.def(id) as D) === "save");

function FormColumn({ node, ids }: { node: NodeApi; ids: unknown[] }) {
  const wide = useWindowDimensions().width >= 720, phone = useWindowDimensions().width < 600;
  const defs = (id: unknown) => (node.def(id) ?? {}) as D, kind = (id: unknown) => node.kind(id);
  const images = ids.filter((id) => kind(id) === "Image"), noPhoto = images.length > 0 && images.every((id) => !node.string(defs(id).url));
  const fieldPaths = new Set(ids.filter((id) => kind(id) === "TextField" && defs(id).variant === "longText").map((id) => bound(defs(id).value)));
  const mirror = (id: unknown) => { // the live-preview card under a long-text field: the editor has its own preview
    if (kind(id) !== "Card") return false;
    const col = defs(defs(id).child), md = (Array.isArray(col.children) ? col.children : []).find((k: unknown) => kind(k) === "Markdown");
    return !!md && fieldPaths.has(bound(defs(md).text));
  };
  const find = (name: string) => ids.find((id) => kind(id) === "Button" && action(defs(id)) === name);
  const long = (id: unknown) => kind(id) === "RichText" || (kind(id) === "TextField" && defs(id).variant === "longText");
  const dictate = ids.some(long) ? find("dictate") : undefined; // no field to carry the mic: the button stays a button
  const own = ["save", "cancel", "remove", ...(dictate ? ["dictate"] : [])]; // drawn by the form itself
  const mic = (field: ReactNode) => !dictate ? field : (
    <View>{field}
      <Pressable role="button" aria-label={tw("Dictate")} onPress={() => node.dispatch(defs(dictate).action)} style={{ position: "absolute", right: 4, bottom: 4, minWidth: theme.minTarget, minHeight: theme.minTarget, alignItems: "center", justifyContent: "center", borderRadius: theme.round.pill, backgroundColor: c.surface }}>{glyph("microphone-outline", 20, c.muted)}</Pressable>
    </View>);
  const short = (id: unknown) => kind(id) === "DateTimeInput" || kind(id) === "Slider" || (kind(id) === "TextField" && defs(id).variant === "number");

  const items: { id: unknown; el: ReactNode; short: boolean }[] = [];
  let skip = -1;
  ids.forEach((id, i) => {
    if (i <= skip) return;
    const d = defs(id), k = kind(id), act = action(d);
    if (k === "Button" && own.includes(act)) return;
    if (mirror(id) || (k === "Image" && noPhoto)) return;
    if (k === "Button" && UNPHOTO.test(act) && noPhoto) return; // "Remove photo" with no photo
    if (k === "Row" && noPhoto && Array.isArray(d.children) && d.children.length) { // the photo row keeps its Photo button, loses Remove
      const keep = d.children.filter((x: unknown) => !UNPHOTO.test(action(defs(x))));
      if (!keep.length) return;
      if (keep.length === 1) return void items.push({ id, short: false, el: <View key={String(id)} style={{ alignSelf: "flex-start" }}>{node.child(keep[0])}</View> });
    }
    const next = ids[i + 1];
    if (k === "Text" && d.variant === "caption" && next !== undefined && kind(next) === "Button" && !["save", "cancel", "remove"].includes(action(defs(next)))) { // a status line and its one action: one compact row, or two where the button's words are long
      skip = i + 1;
      return void items.push({ id, short: false, el: <View key={String(id)} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: theme.space(3) }}><View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 200 }}>{node.child(id)}</View>{node.child(next)}</View> });
    }
    if (k === "Button") return void items.push({ id, short: false, el: <View key={String(id)} style={{ alignSelf: "flex-start" }}>{node.child(id)}</View> });
    if (k === "TextField" && d.variant === "longText" && MARKDOWNISH.test(`${node.string(d.label)} ${node.string(d.placeholder)}`)) { // markdown is for the editor, not for the person: the shared writing field
      const label = node.string(d.label).replace(/\s*\(markdown\)/i, "");
      return void items.push({ id, short: false, el: <View key={String(id)} style={{ gap: theme.space(1.5) }}><FormLabel text={label} />{mic(<RichText def={{ ...d, id: String(id), component: "RichText", compact: true, label: "", placeholder: "" }} node={node} />)}</View> });
    }
    items.push({ id, short: short(id), el: long(id) ? mic(node.child(id)) : node.child(id) });
  });

  const body: ReactNode[] = [];
  for (let i = 0; i < items.length; i++) {
    const a = items[i], b = items[i + 1];
    if (wide && a.short && b?.short) { body.push(<View key={String(a.id)} style={{ flexDirection: "row", gap: theme.space(4), alignItems: "flex-start" }}><View style={{ flex: 1, minWidth: 0 }}>{a.el}</View><View style={{ flex: 1, minWidth: 0 }}>{b.el}</View></View>); i++; }
    else body.push(<View key={String(a.id)}>{a.el}</View>);
  }
  const save = find("save"), cancel = find("cancel"), del = find("remove");
  return (
    <InForm.Provider value>
      <View style={[{ width: "100%", maxWidth: theme.page.form, alignSelf: "center", gap: theme.space(5), paddingVertical: theme.space(2) }, node.style]} {...node.a11y}>
        {body}
        <View style={[{ flexDirection: "row", alignItems: "center", gap: theme.space(3), paddingTop: theme.space(2) }, phone && isWeb() && ({ position: "sticky", bottom: 0, backgroundColor: c.bg, paddingBottom: theme.space(3), zIndex: 2 } as object)]}>
          {save ? <View style={phone ? { flex: 1 } : { minWidth: 160 }}>{node.child(save)}</View> : null}
          {cancel ? node.child(cancel) : null}
          {del ? <View style={{ marginLeft: "auto" }}>{node.child(del)}</View> : null}
        </View>
      </View>
    </InForm.Provider>
  );
}

defineLayout({ name: "form", kind: "Column", match: isForm, render: FormColumn });
