import { Platform } from "react-native";
import { theme } from "@utopia/theme/theme";
import { afterHome } from "@utopia/util/lazyLib";
import { BASE_URL } from "@utopia/util/baseUrl";
import { log } from "@utopia/net/log";

/** On the web, Utopia installs like an app (Add to Home Screen / Install) and opens offline. */
export function installable() {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  const head = (tag: string, attrs: Record<string, string>) =>
    document.head.appendChild(Object.assign(document.createElement(tag), attrs));
  head("meta", { name: "theme-color", content: theme.color.bg }); // browser bars, and the Mac app's window, which reads it
  if (!location.protocol.startsWith("http")) return;
  const base = BASE_URL; // "/utopia" on GitHub Pages
  head("link", { rel: "manifest", href: `${base}/manifest.webmanifest` });
  head("link", { rel: "apple-touch-icon", href: `${base}/icon-180.png` });
  head("meta", { name: "apple-mobile-web-app-capable", content: "yes" });
  head("meta", { name: "apple-mobile-web-app-status-bar-style", content: theme.mode === "dark" ? "black-translucent" : "default" }); // light: dark text on a light bar
  head("meta", { name: "apple-mobile-web-app-title", content: "Utopia" });
  const build = document.querySelector<HTMLMetaElement>('meta[name="utopia-build"]')?.content ?? "dev"; // set by scripts/pwa.mjs
  // after Home is up and the device idle: the install downloads the whole build (ADR 0063) and must not compete with the first load. Offline works from the next visit.
  afterHome(() => void navigator.serviceWorker?.register(`${base}/sw.js?v=${build}`, { scope: `${base}/` }).catch((e: unknown) => log("", "sync", `offline copy not set up: ${String(e)}`)), { delay: 2500 });
}
