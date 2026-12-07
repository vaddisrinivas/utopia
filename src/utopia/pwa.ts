import { Platform } from "react-native";

/** On the web, Utopia installs like an app (Add to Home Screen / Install) and opens offline. */
export function installable() {
  if (Platform.OS !== "web" || typeof document === "undefined" || !location.protocol.startsWith("http")) return;
  const base = process.env.EXPO_BASE_URL ?? ""; // "/utopia" on GitHub Pages
  const head = (tag: string, attrs: Record<string, string>) =>
    document.head.appendChild(Object.assign(document.createElement(tag), attrs));
  head("link", { rel: "manifest", href: `${base}/manifest.webmanifest` });
  head("link", { rel: "apple-touch-icon", href: `${base}/icon-180.png` });
  head("meta", { name: "theme-color", content: "#0b0f17" });
  head("meta", { name: "apple-mobile-web-app-capable", content: "yes" });
  head("meta", { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" });
  head("meta", { name: "apple-mobile-web-app-title", content: "Utopia" });
  navigator.serviceWorker?.register(`${base}/sw.js`, { scope: `${base}/` }).catch(() => undefined);
}
