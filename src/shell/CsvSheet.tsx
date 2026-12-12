// App menu › Export a list as CSV / Import CSV: pick the list (if several), then the file; an import previews first.
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { Banner, Btn, H, Muted, Row, Sheet, toast } from "../renderer/ui";
import { theme } from "../renderer/theme";
import { csvLists, csvName, exportCsv, parseImport, withItems, type Import } from "../utopia/csv";
import { pickText, sendFile } from "../../packages/native/files";
import { library } from "../utopia/device";
import type { UtopiaPackage } from "../utopia/package";

import { w } from "./strings/localize";
const { color: c, size: t, space: s } = theme;
const SHOWN = 4;

const send = (name: string, text: string) => sendFile(name, text, "text/csv");
const pick = () => pickText(["text/csv", "text/comma-separated-values", "text/plain"]);

export function CsvSheet({ pkg, id, mode, onClose, onChanged }: { pkg: UtopiaPackage; id: string; mode: "export" | "import" | null; onClose: () => void; onChanged: () => void }) {
  const [list, setList] = useState(""), [imp, setImp] = useState<Import | null>(null), [err, setErr] = useState(""), [sure, setSure] = useState(false);
  const lists = mode ? csvLists(pkg, library.data(id)) : [];
  const done = () => (setList(""), setImp(null), setErr(""), setSure(false), onClose());

  const go = async (l: string) => {
    setList(l);
    setErr("");
    try {
      if (mode === "export") {
        await send(csvName(pkg, l), exportCsv(pkg, library.data(id), l));
        toast(w("Exported {l}", { l }));
        return done();
      }
      const text = await pick();
      if (text === null) return lists.length > 1 ? setList("") : done();
      setImp(parseImport(pkg, library.data(id), l, text));
    } catch (e) {
      setErr((e as Error).message || w("That didn't work"));
    }
  };
  useEffect(() => { if (mode && lists.length === 1 && !list && !err) queueMicrotask(() => void go(lists[0])); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = (how: "append" | "replace") => {
    if (!imp) return;
    const before = library.data(id);
    library.keep(id, "Before a CSV import");
    library.save(id, withItems(before, list, imp.items, how));
    const n = imp.items.length;
    done();
    onChanged();
    toast(`${how === "replace" ? "Replaced" : "Added"} ${n} ${n === 1 ? "row" : "rows"} in ${list}`, how === "replace" ? () => {
      const s = library.snapshot();
      library.apply({ ...s, data: before ? { ...s.data, [id]: before } : s.data }); // like a sync: no workflows run for items that were already there
      library.syncSoon();
      onChanged();
    } : undefined);
  };

  return (
    <Sheet open={!!mode} onClose={done} panel>
      <H>{mode === "export" ? w("Export a list as CSV") : w("Import CSV")}</H>
      {err ? <Banner>{err}</Banner> : null}
      {!lists.length ? <Muted>{w("This app has no lists.")}</Muted>
        : imp ? (
          <>
            <Muted>{w(imp.items.length === 1 ? "1 row for {list}. Matched: {fields}." : "{n} rows for {list}. Matched: {fields}.", { n: imp.items.length, list, fields: imp.mapped.join(", ") })}</Muted>
            {imp.unknown.length ? <Muted>{w("Skipped, no such field: {fields}.", { fields: imp.unknown.join(", ") })}</Muted> : null}
            <View style={{ gap: s(1) }} accessibilityLabel={w("Preview")}>
              <View style={{ flexDirection: "row", gap: s(2) }}>{imp.mapped.map((m) => <Text key={m} numberOfLines={1} style={{ flex: 1, color: c.muted, fontSize: t.sm, fontWeight: "700" }}>{m}</Text>)}</View>
              {imp.items.slice(0, SHOWN).map((it, i) => (
                <View key={i} style={{ flexDirection: "row", gap: s(2) }}>{imp.mapped.map((m) => <Text key={m} numberOfLines={1} style={{ flex: 1, color: c.text, fontSize: t.sm }}>{it[m] === undefined ? "" : String(it[m])}</Text>)}</View>
              ))}
              {imp.items.length > SHOWN ? <Muted>{w("and {p1} more", { p1: imp.items.length - SHOWN })}</Muted> : null}
            </View>
            {sure ? (
              <>
                <Text style={{ color: c.text, fontSize: t.md, fontWeight: "700" }}>{w("Replace everything in {list}?", { list })}</Text>
                <Muted>{w("History keeps a copy, and Undo brings it back.")}</Muted>
                <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: s(2) }}>
                  <Btn label={w("Cancel")} kind="ghost" onPress={() => setSure(false)} />
                  <Btn label={w("Replace")} kind="danger" onPress={() => run("replace")} />
                </View>
              </>
            ) : (
              <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: s(2) }}>
                <Btn label={w("Cancel")} kind="ghost" onPress={done} />
                <Btn label={w("Replace")} onPress={() => setSure(true)} />
                <Btn label={w("Append")} kind="primary" onPress={() => run("append")} />
              </View>
            )}
          </>
        )
        : lists.length > 1 ? (
          <>
            <Muted>{w("Which list?")}</Muted>
            {lists.map((l) => <Row key={l} title={l} accessibilityLabel={l} onPress={() => void go(l)} right={String((library.data(id)?.[l] as unknown[] | undefined)?.length ?? 0)} line />)}
          </>
        ) : err ? <View style={{ alignItems: "flex-end" }}><Btn label={w("Close")} kind="ghost" onPress={done} /></View> : null}
    </Sheet>
  );
}
