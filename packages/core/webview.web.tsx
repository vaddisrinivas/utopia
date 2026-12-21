// react-native-webview has no web build; this is the part of its API 10tap-editor uses (the same pattern: an iframe, `onMessage`, `postMessage`, `injectJavaScript`), so the editor runs in an iframe on web
// (metro.config.js points `react-native-webview` here on web). The page is a same-origin static file (public/editor/index.html), so the app's CSP (script-src 'self') holds.
import { forwardRef, useImperativeHandle, useRef } from "react";

type Props = { source?: { uri?: string }; onMessage?: (e: { nativeEvent: { data: string } }) => void; onLoad?: (e: unknown) => void; onLoadStart?: (e: unknown) => void; injectedJavaScript?: string; injectedJavaScriptBeforeContentLoaded?: string; style?: unknown; containerStyle?: unknown };
type Win = Window & { eval(js: string): unknown; ReactNativeWebView?: { postMessage(d: string): void } };
export const WebView = forwardRef<unknown, Props>(function WebView({ source, onMessage, onLoad, onLoadStart, injectedJavaScript, injectedJavaScriptBeforeContentLoaded, style, containerStyle }, ref) {
  const frame = useRef<HTMLIFrameElement>(null), win = () => frame.current?.contentWindow as Win | null | undefined;
  useImperativeHandle(ref, () => ({ postMessage: (d: string) => win()?.postMessage(d, "*"), injectJavaScript: (js: string) => void win()?.eval(js), requestFocus: () => frame.current?.focus(), reload: () => win()?.location.reload() }));
  const flat = Object.assign({}, ...[containerStyle, style].flat(2).filter(Boolean));
  return <iframe ref={frame as never} src={source?.uri} title="Editor" style={{ border: 0, width: "100%", height: "100%", background: "transparent", ...flat }} onLoad={(e) => {
    const w = win(); if (!w) return;
    w.ReactNativeWebView = { postMessage: (data) => onMessage?.({ nativeEvent: { data } }) };
    onLoadStart?.({}); if (injectedJavaScriptBeforeContentLoaded) w.eval(injectedJavaScriptBeforeContentLoaded); if (injectedJavaScript) w.eval(injectedJavaScript); onLoad?.(e);
  }} />;
});
