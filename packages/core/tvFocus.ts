// The TV focus ring (ADR 0074): drawn by the renderer, as every frame is (ADR 0076). Imported once by src/shell/tvKeys.ts.
import { useNavigation } from "expo-router";
import { createElement, forwardRef, useEffect, useState, type ComponentType } from "react";
import * as RN from "react-native";
import { isTV } from "@utopia/util/tv";
import { theme } from "@utopia/theme/theme";
/**
 * A visible focus ring on every Pressable on a TV (ADR 0074): react-native-tvos tells a Pressable's style function `focused`, and an outline plus a small lift makes the
 * eye find it from the sofa (theme.focus, the same tokens as the web's ring). Done once, over the library's export, so no control needs its own.
 */
const ring = () => ({ outlineWidth: theme.focus.ring, outlineStyle: "solid", borderRadius: theme.round.md, outlineColor: theme.color.accent, outlineOffset: -theme.focus.ring, /* inside: a control in a card that clips (a widget's open button) would lose an outside ring */ transform: [{ scale: theme.focus.scale }], zIndex: 1 });
if (isTV() && RN.Platform.OS === "android") {
  const real = require("react-native") as typeof RN; // the module itself: `import * as` is a copy, and every other file reads this one
  const Base = real.Pressable as unknown as ComponentType<Record<string, unknown>>;
  type Ev = { target?: unknown };
  type P = { disabled?: boolean | null; style?: unknown; onFocus?: (e: Ev) => void; onBlur?: (e: Ev) => void };
  // A screen under another stays mounted and keeps the focus its control had, so the arrows then moved nothing visible (and OK pressed the hidden control): only the top screen's controls take focus.
  const useTop = () => {
    const nav = useNavigation(), [top, setTop] = useState(() => nav.isFocused());
    useEffect(() => { const off = [nav.addListener("focus", () => setTop(true)), nav.addListener("blur", () => setTop(false))]; setTop(nav.isFocused()); return () => off.forEach((f) => f()); }, [nav]);
    return top;
  };
  const claimed = new WeakSet<object>();
  // Focus events bubble, so a Pressable around another one hears the inner one's focus: only its own count (target is the host view or its tag).
  const Focusable = forwardRef<unknown, P>(({ style, onFocus, onBlur, ...rest }, ref) => {
    const nav = useNavigation(), [first] = useState(() => !claimed.has(nav) && !!claimed.add(nav)); // the screen's first control is where focus starts: from the native header the arrows do not go down into the page
    const [on, setOn] = useState(false), [node, setNode] = useState<unknown>(null), top = useTop();
    const mine = (e: Ev) => e.target === node || e.target === real.findNodeHandle(node as never);
      // eslint-disable-next-line react-hooks/refs -- the forwarded ref is set by a callback, not read in render
    return createElement(Base, {
      ...rest, ...((!top || rest.disabled) && { focusable: false, isTVSelectable: false }), ...(first && top && { hasTVPreferredFocus: true }), ref: (n: unknown) => { setNode(n); if (typeof ref === "function") ref(n); else if (ref) ref.current = n; },
      onFocus: (e: Ev) => { if (mine(e)) setOn(true); onFocus?.(e); }, onBlur: (e: Ev) => { if (mine(e)) setOn(false); onBlur?.(e); },
      style: (st: object) => [typeof style === "function" ? (style as (s: object) => unknown)(st) : style, on && ring()],
    });
  });
  Object.defineProperty(real, "Pressable", { get: () => Focusable, configurable: true });
}
