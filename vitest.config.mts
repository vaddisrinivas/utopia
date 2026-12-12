import { defineConfig } from "vitest/config";

// Renderer tests run React Native components through react-native-web in jsdom.
export default defineConfig({
  resolve: {
    alias: [
      { find: /^cyberchef\/(src\/.*)$/, replacement: `${import.meta.dirname}/node_modules/cyberchef/$1` }, // tools: single CyberChef ops (packages/tools/cc.ts)
      { find: /^react-native$/, replacement: "react-native-web" },
      { find: /^(expo-(brightness|constants|device|keep-awake|localization|media-library|network|print)|react-native-nfc-manager)$/, replacement: `${import.meta.dirname}/test/stubs/native.ts` },
      { find: /^(@expo\/vector-icons|expo-image|@react-native-community\/slider|expo-blur|expo-linear-gradient|expo-video|lottie-react-native|react-native-(calendars|confetti-cannon|gifted-charts|markdown-display|qrcode-svg|svg|webview))$/, replacement: `${import.meta.dirname}/test/stubs/ui.tsx` },
    ],
    extensions: [".web.tsx", ".web.ts", ".tsx", ".ts", ".web.js", ".js", ".mjs", ".json"],
  },
  define: { __DEV__: "true" },
  test: {
    globals: true,
    include: ["test/**/*.test.{ts,tsx}"],
    environment: "node",
    testTimeout: 20000, // the tools' JS sandbox (quickjs) starts slower on CI runners than 5 s
    server: { deps: { inline: ["cyberchef", "crypto-api"] } }, // crypto-api (a CyberChef dep) imports without file extensions
  },
});
