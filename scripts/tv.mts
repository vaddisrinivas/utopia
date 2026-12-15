// The TV build (ADR 0055): npm run build:tv -- ios|android [--build] [--dir .tv-build]. Phone builds keep stock react-native. A TV build is made in a copy of the repo
// (default .tv-build/, node_modules cloned) whose react-native is react-native-tvos, so nothing in the working tree changes. EXPO_TV=1 turns on
// @react-native-tvos/config-tv (the tvOS target, the Leanback launcher) and metro.config.js's stand-ins for libraries with no tvOS build.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** react-native-tvos publishes one build per react-native minor (0.88.1-0 for 0.88.x): the matching one, or null when this react-native has none. */
export const TVOS = "react-native-tvos@0.88.1-0";
/** Plugins the TV build leaves out: each adds a target, an entitlement or native code a TV does not have (app.config.ts reads UTOPIA_DROP). */
export const DROP = ["@bacons/apple-targets", "expo-widgets", "expo-share-intent", "./plugins/car.js", "@kingstinct/react-native-healthkit", "react-native-nfc-manager", "react-native-ble-plx", "expo-speech-recognition", "expo-quick-actions", "./plugins/voice.js", "./plugins/modes.js"];
/** Modules whose podspec says tvOS but whose code does not compile for it: autolinking leaves them out (package.json `expo.autolinking.exclude`, in the copy). */
export const UNLINK = ["expo-quick-actions"];
export const env = (platform: "ios" | "android"): Record<string, string> => ({ EXPO_TV: "1", LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8", ...(platform === "ios" ? { UTOPIA_DROP: JSON.stringify(DROP) } : {}) });

const run = (cmd: string, args: string[], cwd: string, e: Record<string, string> = {}) => {
  console.log(`$ ${[cmd, ...args].join(" ")}`);
  if (spawnSync(cmd, args, { cwd, stdio: "inherit", env: { ...process.env, ...e } }).status) throw new Error(`failed: ${cmd} ${args.join(" ")}`);
};

export function build(platform: "ios" | "android", dir: string, compile: boolean) {
  const root = process.cwd(), d = resolve(dir), e = env(platform);
  mkdirSync(d, { recursive: true });
  run("rsync", ["-a", "--delete", "--exclude", "node_modules", "--exclude", ".git", "--exclude", "ios", "--exclude", "android", "--exclude", ".tv-build", "--exclude", "dist", "--exclude", "review", "--exclude", "dd", `${root}/`, `${d}/`], root);
  if (!existsSync(join(d, "node_modules"))) run("cp", ["-cR", join(root, "node_modules"), join(d, "node_modules")], root); // clones on APFS
  run("npm", ["pkg", "set", `dependencies.react-native=npm:${TVOS}`], d);
  if (platform === "ios") run("npm", ["pkg", "set", "--json", `expo.autolinking.exclude=${JSON.stringify(UNLINK)}`], d);
  // --legacy-peer-deps: a peer range like ">=0.59" does not match the fork's "0.88.1-0" (a prerelease), and npm would add a second, real react-native beside it
  run("npm", ["install", "--legacy-peer-deps", "--no-audit", "--no-fund", "--ignore-scripts"], d);
  run("npx", ["expo", "prebuild", "-p", platform, "--clean", "--no-install"], d, e);
  if (platform === "ios") {
    run("pod", ["install"], join(d, "ios"), e);
    if (compile) run("xcodebuild", ["-workspace", "Utopia.xcworkspace", "-scheme", "Utopia", "-sdk", "appletvsimulator", "-configuration", "Debug", "-destination", "generic/platform=tvOS Simulator", "-derivedDataPath", "../dd", "CODE_SIGNING_ALLOWED=NO", "build"], join(d, "ios"), e);
  } else if (compile) run("./gradlew", [":app:assembleDebug"], join(d, "android"), e);
  console.log(`TV ${platform} project: ${d}/${platform}`);
}

if (process.argv[1]?.endsWith("tv.mts")) {
  const a = process.argv.slice(2), p = a.find((x) => x === "ios" || x === "android") as "ios" | "android" | undefined;
  if (!p) throw new Error("usage: npm run build:tv -- ios|android [--build] [--dir .tv-build]");
  const i = a.indexOf("--dir");
  build(p, i >= 0 ? a[i + 1] : ".tv-build", a.includes("--build"));
}
