// app-hotkeys: wraps an app's screens. The keys in `utopia.keys` run the app's own actions (web and Mac; a phone has no keyboard to listen to), never while an IME is composing, never a
// plain letter while a field is being typed in, and never the shell's keys (utopia/hotkeys.ts keeps those out). `?` and the ⋯ menu's "Keyboard shortcuts" list them in a sheet.
import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Platform, Text, View } from "react-native";
import { bindings, matches } from "@utopia/blocks/hotkeys";
import type { AppRuntime } from "@utopia/runtime/runtime";
import { setHelp } from "./chrome";
import { composing } from "./ime";
import { menuFor, publishMenu } from "./menus";
import { theme } from "@utopia/theme/theme";
import { Sheet } from "./ui";
import { w } from "./host";

const c = theme.color;
type Nav = { userAgentData?: { platform?: string } };
const mac = () => /mac|iphone|ipad/i.test((navigator as Nav).userAgentData?.platform ?? navigator.platform ?? "");
const typing = (t: EventTarget | null) => { const e = t as HTMLElement | null; return !!e && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || e.isContentEditable); };

export function AppKeys({ runtime, children }: { runtime: AppRuntime; children: ReactNode }) {
  const web = Platform.OS === "web", keys = runtime.pkg.utopia.keys, [open, setOpen] = useState(false), list = useMemo(() => (web && keys ? bindings(keys, mac()) : []), [web, keys]), now = useRef(list), here = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => void (now.current = list));
  useEffect(() => {
    if (!list.length) return;
    const on = (e: KeyboardEvent) => {
      if ((here.current as { checkVisibility?: () => boolean } | null)?.checkVisibility?.() === false) return; // a screen the router keeps but does not show (ADR 0130)
      if (e.defaultPrevented || e.repeat || composing(e) || document.querySelector('[aria-modal="true"]')) return;
      const plain = !e.metaKey && !e.ctrlKey && !e.altKey;
      if (plain && typing(e.target)) return; // a letter typed into a field is the field's
      if (e.key === "?" && plain) return void (e.preventDefault(), setOpen(true));
      const hit = now.current.find((b) => matches(e, b.combo, mac()));
      if (!hit) return;
      e.preventDefault();
      try { void runtime.call(hit.action).catch(() => undefined); } catch { /* an action the app lost: nothing to run */ }
    };
    window.addEventListener("keydown", on, true); // on the way down: a text field stops its keydown from bubbling
    return () => window.removeEventListener("keydown", on, true);
  }, [list.length, runtime]);
  useEffect(() => void (list.length && publishMenu(runtime.pkg.utopia.id, menuFor(keys, mac()))), [list.length, keys, runtime]); // the desktop shell shows the app's keys as its menu
  useEffect(() => {
    if (!list.length) return;
    setHelp({ key: "keys-help", label: w("Keyboard shortcuts"), icon: "keyboard-outline", run: () => setOpen(true) });
    return () => setHelp(null);
  }, [list.length]);
  return (
    <>
      {children}
      <View ref={here} style={{ position: "absolute" }} />
      <Sheet open={open} onClose={() => setOpen(false)} panel>
        <View role="list" aria-label={w("Keyboard shortcuts")} style={{ gap: theme.space(2) }}>
          <Text role="heading" style={{ color: c.text, fontSize: theme.size.lg, fontWeight: "700" }}>{w("Keyboard shortcuts")}</Text>
          {list.map((b) => (
            <View key={b.shown} role="listitem" style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.space(3) }}>
              <Text style={{ color: c.text, fontSize: theme.size.md, flex: 1 }}>{b.label}</Text>
              <Text style={{ color: c.muted, fontSize: theme.size.sm, fontWeight: "700", fontVariant: ["tabular-nums"], backgroundColor: c.raised, borderRadius: theme.round.sm, paddingHorizontal: theme.space(2), paddingVertical: theme.space(1) }}>{b.shown}</Text>
            </View>
          ))}
        </View>
      </Sheet>
    </>
  );
}
