import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SideTabs, TabBar, type useChrome } from "../renderer/chrome";
import { useWindowClass } from "../renderer/layout";
import { Menu } from "../renderer/ui";
import { w } from "./strings/localize";

/** An app's sections (what its screens hand up, renderer/chrome.ts) around its content: a bottom bar on a phone, a column beside it once the window is expanded, a strip between. */
export function Tabbed({
  tabs,
  accent,
  show,
  children,
}: {
  tabs: ReturnType<typeof useChrome>["tabs"];
  accent: string;
  show: boolean;
  children: ReactNode;
}) {
  const cls = useWindowClass(),
    bottom = useSafeAreaInsets().bottom,
    [more, setMore] = useState(false);
  const shown =
    show && tabs.length > 1
      ? cls === "compact"
        ? "bar"
        : cls === "expanded"
          ? "side"
          : "strip"
      : "";
  return (
    <View style={{ flex: 1, flexDirection: "row" }}>
      {shown === "side" ? <SideTabs tabs={tabs} accent={accent} /> : null}
      <View style={{ flex: 1 }}>
        {children}
        {shown === "bar" ? (
          <TabBar
            tabs={tabs}
            accent={accent}
            bottom={bottom}
            more={() => setMore(true)}
          />
        ) : null}
      </View>
      <Menu
        open={more}
        onClose={() => setMore(false)}
        items={tabs
          .slice(4)
          .map((t) => ({ label: t.label, icon: t.icon, onPress: t.run }))}
        title={w("More")}
      />
    </View>
  );
}
