import { Redirect, Stack } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, Text } from "react-native";
import { theme } from "../renderer/theme";
import { Muted, page, Row } from "../renderer/ui";

/**
 * Hidden parity screen (docs/design/parity.md, step 2): replays test/parity's recordings on this engine and shows each hash beside the Node one.
 * Only in builds made with EXPO_PUBLIC_UTOPIA_DEBUG=1. The flag is inlined at build time, so any other build (Pages, stores) folds the require
 * away: no recordings and no replayer in the bundle, and /debug just goes home.
 */
type Parity = typeof import("../../test/parity/replay");
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a static import would bundle it everywhere
const parity: Parity | null = process.env.EXPO_PUBLIC_UTOPIA_DEBUG === "1" ? require("../../test/parity/replay") : null;

export default function Debug() {
  return parity ? <Replays p={parity} /> : <Redirect href="/" />;
}

type Result = { app: string; hash: string; want?: string };
function Replays({ p }: { p: Parity }) {
  const c = theme.color, at = p.here(), [rows, setRows] = useState<Result[]>([]), [done, setDone] = useState(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      for (const r of p.recordings.recordings) {
        const hash = await p.replay(r).then((x) => x.hash, (e: Error) => `error: ${e.message}`);
        if (!live) return;
        setRows((x) => [...x, { app: r.app, hash, want: at.recorded && r.hash[at.recorded] }]);
        await new Promise((ok) => setTimeout(ok)); // paint between apps
      }
      setDone(true);
    })();
    return () => void (live = false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const same = rows.filter((r) => r.hash === r.want).length;
  // One line of JSON for scripts/parity-web.mts (and for copying off a phone).
  const result = JSON.stringify({ ...at, done, hashes: Object.fromEntries(rows.map((r) => [r.app, r.hash])) });
  useEffect(() => void (done && console.log(`parity-result ${result}`)), [done]); // eslint-disable-line react-hooks/exhaustive-deps -- read by scripts/devices from logcat, the simulator log or the Mac app's stdout
  return (
    <ScrollView contentContainerStyle={page}>
      <Stack.Screen options={{ title: "Parity" }} />
      <Muted>{`${at.zone} · ${at.locale} · ${at.recorded ? `${same} of ${rows.length} match Node` : "no Node hashes for this zone"}${done ? " · done" : " · running…"}`}</Muted>
      {/* kept above the rows so it stays on screen: Maestro's iOS hierarchy only exposes on-screen nodes, and the Maestro flows in scripts/devices/flows read this line out of it */}
      <Text testID="parity-result" selectable style={{ color: c.muted, fontSize: theme.size.xs, fontFamily: "monospace" }}>{result}</Text>
      {rows.map((r) => (
        <Row key={r.app} title={r.app} sub={r.hash} right={<Text style={{ color: !r.want ? c.muted : r.hash === r.want ? c.good : c.danger }}>{!r.want ? "–" : r.hash === r.want ? "✓" : `✗ ${r.want}`}</Text>} />
      ))}
    </ScrollView>
  );
}
