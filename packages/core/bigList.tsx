// A list of any length (ADR 0070, R3): FlashList recycles a screenful of rows; the rows themselves come a page at a time from a RowSource (compute pool or storage adapter),
// and only a few pages stay in memory. Scrolling a million rows renders and holds a bounded number.
import { FlashList } from "@shopify/flash-list";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { Text, View } from "react-native";
import type { Row, RowSource } from "@utopia/capabilities/compute/rows";
import { theme } from "@utopia/theme/theme";

const PAGE = 100, KEEP = 12; // rows per request; pages kept (≈1,200 rows)

/** The count, and `row(i)`: the row if its page is loaded (else undefined and the page is fetched). Re-renders when a page arrives. */
export function useRowWindow(source: RowSource | undefined, page = PAGE, keep = KEEP) {
  const [version, tick] = useState(0), pages = useRef(new Map<number, Row[]>()), asked = useRef(new Set<number>()), [count, setCount] = useState(0);
  useEffect(() => {
    let live = true;
    pages.current = new Map(); asked.current = new Set(); // new ones: a page still on its way for the last source lands in the old
    void source?.count().then((n) => live && (setCount(n), tick((t) => t + 1)), () => live && setCount(0));
    return () => { live = false; };
  }, [source]);
  const row = useCallback((i: number): Row | undefined => {
    const p = Math.floor(i / page), hit = pages.current.get(p);
    if (hit) { pages.current.delete(p); pages.current.set(p, hit); return hit[i - p * page]; } // most recent last
    if (source && !asked.current.has(p)) {
      const mine = pages.current, wait = asked.current;
      wait.add(p);
      void source.slice(p * page, (p + 1) * page).then((rows) => {
        mine.set(p, rows); wait.delete(p);
        while (mine.size > keep) mine.delete(mine.keys().next().value!);
        tick((t) => t + 1);
      }, () => wait.delete(p)); // asked again when the row is next drawn
    }
    return undefined;
  }, [source, page, keep]);
  return { count, row, version, loaded: () => pages.current.size };
}

/** Virtualized rows. `render(row, index)` draws a loaded row; a row still coming is a blank of the same height. */
export function BigList({ source, render, rowHeight = 44, label, header }: { source: RowSource | undefined; render: (row: Row, index: number) => ReactElement; rowHeight?: number; label?: string; header?: ReactElement }) {
  const { count, row, version } = useRowWindow(source), data = useMemo(() => new Array<undefined>(count), [count]); // sparse: a million slots, no memory
  return (
    <View style={{ flex: 1, minHeight: 120 }} role="list" aria-label={label} aria-rowcount={count}>
      <FlashList
        data={data} extraData={version} ListHeaderComponent={header} keyExtractor={(_, i) => String(i)}
        renderItem={({ index }) => { const r = row(index); return <View role="listitem" aria-rowindex={index + 1} style={{ minHeight: rowHeight, justifyContent: "center" }}>{r ? render(r, index) : <Text style={{ color: theme.color.muted }}> </Text>}</View>; }}
      />
    </View>
  );
}
