import { createContext, useContext, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { explainValue, sourceLines, sources } from "../../packages/runtime/explain";
import type { AppRuntime } from "../../packages/runtime/runtime";
import { w } from "../shell/strings/localize";
import { theme } from "./theme";
import { Muted, Sheet } from "./ui";

const c = theme.color;
/** A field name as words: "dueDate" and "due_date" read "due date". */
const plain = (f: string) => f.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase();
/** Asks to explain the number at a computed path; null where no screen of an app is showing. */
const Explain = createContext<((path: string) => void) | null>(null);
/** The pointer a Stat's value reads, when it is one of the app's computed values (then a tap can explain it). */
export function useExplain(value: unknown): (() => void) | undefined {
  const ask = useContext(Explain), path = value && typeof value === "object" ? (value as { "@path"?: unknown })["@path"] : undefined;
  return ask && typeof path === "string" && path.startsWith("/") ? () => ask(path) : undefined;
}
/** Wraps an app's screens: a tapped total opens "how this was worked out" — the rows counted, the rows left out, what was missing, and where it comes from. Reads only; saves nothing. */
export function Explainable({ runtime, children }: { runtime: AppRuntime; children: ReactNode }) {
  const [path, setPath] = useState<string | null>(null), pkg = runtime.pkg;
  const computed = path && pkg.utopia.computed?.[path] !== undefined, e = computed ? explainValue(pkg, runtime.data, path!) : null;
  const rows = (title: string, list: { label: string; value?: unknown }[]) => list.length ? (
    <View style={{ gap: 2 }}><Text style={{ color: c.text, fontWeight: "600" }}>{title}</Text>{list.map((r, i) => <Muted key={i}>{r.label}{r.value !== undefined ? ` · ${String(r.value)}` : ""}</Muted>)}</View>
  ) : null;
  return (
    <Explain.Provider value={(p) => (pkg.utopia.computed?.[p] !== undefined ? setPath(p) : undefined)}>
      {children}
      <Sheet open={!!computed} onClose={() => setPath(null)} panel>
        <View style={{ gap: theme.space(3) }}>
          <Text style={{ color: c.text, fontSize: theme.size.lg, fontWeight: "700" }}>{w("How this was worked out")}</Text>
          {e ? <Muted>{w("{fn} of {field}: {total}", { fn: e.fn, field: e.field ? plain(e.field) : w("rows"), total: String(e.total) })}</Muted> : null}
          {e && rows(w("Counted"), e.counted)}
          {e && rows(w("Left out"), e.left)}
          {e && rows(w("Missing, so skipped"), e.defaulted)}
          {computed ? <View style={{ gap: 2 }}><Text style={{ color: c.text, fontWeight: "600" }}>{w("Comes from")}</Text>{sourceLines(sources(pkg, path!)).map((l, i) => <Muted key={i}>{l}</Muted>)}</View> : null}
        </View>
      </Sheet>
    </Explain.Provider>
  );
}
