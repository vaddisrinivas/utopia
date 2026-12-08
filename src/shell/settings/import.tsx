// Settings › Import: pick where the data comes from, a file, then the app and list it lands in; preview, then append or replace.
import { useState } from "react";
import { Text, View } from "react-native";
import { Banner, Btn, Field, Muted, Row, Section } from "../../renderer/ui";
import { theme } from "../../renderer/theme";
import { library } from "../../utopia/device";
import { csvLists, withItems } from "../../utopia/csv";
import { toImport, SOURCES, type Import, type Source } from "../../utopia/import";
import { pickText } from "../../utopia/files";
import type { SectionProps } from ".";

const { color: c, size: t, space: s } = theme;
const SHOWN = 4;

/** Import data from another app's export into one of your lists. Parsers are pure; this screen is the only part that reads a file or writes data. */
export function ImportData({ say, changed }: SectionProps) {
  const [src, setSrc] = useState<Source | null>(null);
  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);
  const [fileName, setFileName] = useState("");
  const [find, setFind] = useState(""), [appId, setAppId] = useState(""), [list, setList] = useState("");
  const [imp, setImp] = useState<Import | null>(null), [err, setErr] = useState(""), [sure, setSure] = useState(false);

  const reset = () => (setSrc(null), setRows(null), setFileName(""), setFind(""), setAppId(""), setList(""), setImp(null), setErr(""), setSure(false));

  const pick = async (source: Source) => {
    setErr("");
    try {
      const text = await pickText(source.types);
      if (text === null) return;
      const parsed = source.parse(text);
      if (!parsed.length) return setErr("That file had nothing to import.");
      setSrc(source);
      setRows(parsed);
      setFileName(`${parsed.length} ${parsed.length === 1 ? "item" : "items"}`);
    } catch (e) {
      setErr((e as Error).message || "That file couldn't be read.");
    }
  };

  const apps = library.all();
  const chosen = apps.find((a) => a.utopia.id === appId);
  const lists = chosen ? csvLists(chosen, library.data(appId)) : [];
  const shown = apps.filter((a) => a.name.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 8);

  const chooseList = (l: string) => {
    setList(l);
    setErr("");
    try {
      setImp(toImport(chosen!, library.data(appId), l, rows!));
    } catch (e) {
      setImp(null);
      setErr((e as Error).message);
    }
  };
  const chooseApp = (id: string) => {
    setAppId(id);
    setList("");
    setImp(null);
    setErr("");
    const ls = csvLists(apps.find((a) => a.utopia.id === id)!, library.data(id));
    if (ls.length === 1) queueMicrotask(() => chooseList(ls[0]));
  };

  const run = (how: "append" | "replace") => {
    if (!imp || !chosen) return;
    const before = library.data(appId);
    library.keep(appId, "Before an import");
    library.save(appId, withItems(before, list, imp.items, how));
    const n = imp.items.length;
    say(`${how === "replace" ? "Replaced" : "Added"} ${n} ${n === 1 ? "row" : "rows"} in ${list}`);
    reset();
    changed();
  };

  return (
    <Section title="Import">
      <Muted>{"Bring data in from another app's export. Pick where it came from, then the file, then the list it joins."}</Muted>
      {err ? <Banner>{err}</Banner> : null}

      {!src ? (
        <View style={{ gap: s(2) }}>
          {SOURCES.map((o) => <Row key={o.id} title={o.label} sub={o.hint} onPress={() => void pick(o)} line />)}
        </View>
      ) : (
        <>
          <Row title={`From ${src.label}`} sub={fileName} right={<Btn label="Start over" kind="ghost" onPress={reset} />} />

          {!imp ? (
            <>
              <Muted>Which app receives it?</Muted>
              <Field value={find} onChangeText={setFind} placeholder="Find an app" accessibilityLabel="Find an app to import into" />
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s(2) }}>
                {shown.map((a) => <Btn key={a.utopia.id} label={`${a.utopia.icon ?? ""} ${a.name}`.trim()} kind={appId === a.utopia.id ? "primary" : "ghost"} onPress={() => chooseApp(a.utopia.id)} />)}
              </View>
              {chosen && lists.length > 1 ? (
                <>
                  <Muted>Which list?</Muted>
                  {lists.map((l) => <Row key={l} title={l} onPress={() => chooseList(l)} right={String((library.data(appId)?.[l] as unknown[] | undefined)?.length ?? 0)} line />)}
                </>
              ) : chosen && !lists.length ? <Muted>That app has no lists to import into.</Muted> : null}
            </>
          ) : (
            <>
              <Muted>{`${imp.items.length} ${imp.items.length === 1 ? "row" : "rows"} for ${list}. Matched: ${imp.mapped.join(", ")}.`}</Muted>
              {imp.unknown.length ? <Muted>{`Skipped, no matching field: ${imp.unknown.join(", ")}.`}</Muted> : null}
              <View style={{ gap: s(1) }} accessibilityLabel="Preview">
                <View style={{ flexDirection: "row", gap: s(2) }}>{imp.mapped.map((m) => <Text key={m} numberOfLines={1} style={{ flex: 1, color: c.muted, fontSize: t.sm, fontWeight: "700" }}>{m}</Text>)}</View>
                {imp.items.slice(0, SHOWN).map((it, i) => (
                  <View key={i} style={{ flexDirection: "row", gap: s(2) }}>{imp.mapped.map((m) => <Text key={m} numberOfLines={1} style={{ flex: 1, color: c.text, fontSize: t.sm }}>{it[m] === undefined ? "" : String(it[m])}</Text>)}</View>
                ))}
                {imp.items.length > SHOWN ? <Muted>{`and ${imp.items.length - SHOWN} more`}</Muted> : null}
              </View>
              {sure ? (
                <>
                  <Text style={{ color: c.text, fontSize: t.md, fontWeight: "700" }}>{`Replace everything in ${list}?`}</Text>
                  <Muted>History keeps a copy, and Undo brings it back.</Muted>
                  <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: s(2) }}>
                    <Btn label="Cancel" kind="ghost" onPress={() => setSure(false)} />
                    <Btn label="Replace" kind="danger" onPress={() => run("replace")} />
                  </View>
                </>
              ) : (
                <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: s(2) }}>
                  <Btn label="Pick another list" kind="ghost" onPress={() => (setImp(null), setList(""))} />
                  <Btn label="Replace" onPress={() => setSure(true)} />
                  <Btn label="Append" kind="primary" onPress={() => run("append")} />
                </View>
              )}
            </>
          )}
        </>
      )}
    </Section>
  );
}
