import { defineConfig } from "vitest/config";

// Renderer tests run React Native components through react-native-web in jsdom.
export default defineConfig({
  resolve: {
    alias: [
      { find: /^react-native$/, replacement: "react-native-web" },
      { find: /^(expo-(brightness|constants|device|keep-awake|localization|media-library|network|print)|react-native-nfc-manager)$/, replacement: `${import.meta.dirname}/test/stubs/native.ts` },
      { find: /^(@expo\/vector-icons|expo-image|@react-native-community\/slider|expo-blur|expo-linear-gradient|expo-video|lottie-react-native|react-native-(calendars|confetti-cannon|gifted-charts|markdown-display|qrcode-svg|webview))$/, replacement: `${import.meta.dirname}/test/stubs/ui.tsx` },
    ],
    extensions: [".web.tsx", ".web.ts", ".tsx", ".ts", ".web.js", ".js", ".json"],
  },
  define: { __DEV__: "true" },
  test: {
    globals: true,
    include: ["test/**/*.test.{ts,tsx}"],
    environment: "node",
  },
});
