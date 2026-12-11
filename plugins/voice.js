// Voice for every app inside Utopia (docs/guide/voice.md), at prebuild. iOS: copies voice/UtopiaIntents.swift into the app target (App
// Intents are found only there) and names the link scheme in Info.plist; the App Group is expo-widgets'. Android: Assistant's
// capabilities (res/xml/shortcuts.xml) on the main activity. The index and the bridge to JS are modules/utopia-voice.
const { IOSConfig, AndroidConfig, withDangerousMod, withInfoPlist, withXcodeProject, withAndroidManifest } = require("expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

const SWIFT = "UtopiaIntents.swift", SRC = require.resolve(`./voice/${SWIFT}`), GEN = "UtopiaCommands.swift";

// Every shell command as its own Shortcuts action with typed values, from plugins/voice/commands.json (test/commands.test.ts keeps it in step
// with src/shell/commands.ts: `npx vitest -u test/commands.test.ts`). Each runs through Voice.perform like RunUtopiaAction; a destructive one
// opens the confirm screen. A value with a fixed list is an AppEnum, so Shortcuts offers its choices.
const q = (t) => JSON.stringify(String(t)); // a Swift string literal: JSON's escapes are Swift's for these texts
const pascal = (id) => id.split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join("");
const RESERVED = ["do", "app", "action", "text", "args", "key"];
const SWIFT_TYPE = { string: "String", number: "Double", boolean: "Bool" };
function commandsSwift(commands) {
  const out = ["// Made by plugins/voice.js from plugins/voice/commands.json at prebuild. Do not edit.", "import AppIntents", "import Foundation", ""];
  for (const c of commands) {
    const T = `Utopia${pascal(c.id)}`, fields = [], req = [];
    for (const p of c.params) {
      let type = SWIFT_TYPE[p.type], value = (v) => (p.type === "string" ? v : p.type === "number" ? `String(format: "%g", ${v})` : `String(${v})`);
      if (p.enum && p.type === "string") {
        type = `${T}${pascal(p.name)}`;
        out.push(`enum ${type}: String, AppEnum {`, ...p.enum.map((v, i) => `  case v${i} = ${q(v)}`),
          `  static let typeDisplayRepresentation: TypeDisplayRepresentation = ${q(p.about)}`,
          `  static let caseDisplayRepresentations: [Self: DisplayRepresentation] = [${p.enum.map((v, i) => `.v${i}: ${q(v)}`).join(", ")}]`, "}");
        value = (v) => `${v}.rawValue`;
      }
      const id = `\`${p.name}\``; // backticks: a param may be a Swift keyword ("is", "in")
      fields.push(`  @Parameter(title: ${q(p.name.replace(/_/g, " "))}, description: ${q(p.about)}) var ${id}: ${type}${p.optional ? "?" : ""}`);
      const key = q(RESERVED.includes(p.name) ? `arg.${p.name}` : p.name); // the request's own keys stay its own (voice.ts reads arg.<name> back)
      req.push(p.optional ? `if let v = ${id} { r[${key}] = ${value("v")} }` : `r[${key}] = ${value(id)}`);
    }
    out.push(`struct ${T}: AppIntent {`, `  static let title: LocalizedStringResource = ${q(c.title)}`, `  static let description = IntentDescription(${q(c.about)})`,
      "  @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }", ...fields,
      "  func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {",
      `    var r = ["do": "run", "app": "shell", "action": ${q(c.id)}]`, ...req.map((l) => `    ${l}`),
      "    let said = try await Voice.perform(self, r)", "    return .result(value: said, dialog: IntentDialog(stringLiteral: said))", "  }", "}", "");
  }
  return out.join("\n");
}

const ios = (config) => {
  config = withInfoPlist(config, (c) => ((c.modResults.UtopiaScheme = c.scheme), c));
  return withXcodeProject(config, (c) => {
    const name = IOSConfig.XcodeUtils.getProjectName(c.modRequest.projectRoot);
    fs.copyFileSync(SRC, path.join(c.modRequest.platformProjectRoot, name, SWIFT));
    fs.writeFileSync(path.join(c.modRequest.platformProjectRoot, name, GEN), commandsSwift(require("./voice/commands.json")));
    for (const f of [SWIFT, GEN]) if (!c.modResults.hasFile(`${name}/${f}`)) IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath: `${name}/${f}`, groupName: name, project: c.modResults });
    return c;
  });
};

// "Open Habits in Utopia" (also the per-app dynamic shortcuts' binding) and "Create milk in Utopia" land on src/app/voice/[do].tsx
const shortcutsXml = (scheme, pkg) => `<?xml version="1.0" encoding="utf-8"?>
<!-- Made by plugins/voice.js: Google Assistant's capabilities for every app inside Utopia (docs/guide/voice.md). -->
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
  <capability android:name="actions.intent.OPEN_APP_FEATURE">
    <intent android:action="android.intent.action.VIEW" android:targetPackage="${pkg}" android:targetClass="${pkg}.MainActivity">
      <url-template android:value="${scheme}://voice/open{?app}" />
      <parameter android:name="feature.name" android:key="app" />
    </intent>
  </capability>
  <capability android:name="actions.intent.CREATE_THING">
    <intent android:action="android.intent.action.VIEW" android:targetPackage="${pkg}" android:targetClass="${pkg}.MainActivity">
      <url-template android:value="${scheme}://voice/add{?text,app}" />
      <parameter android:name="thing.name" android:key="text" />
      <parameter android:name="thing.description" android:key="app" />
    </intent>
  </capability>
</shortcuts>
`;

const android = (config) => {
  config = withAndroidManifest(config, (c) => {
    const main = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults);
    main["meta-data"] = [...(main["meta-data"] ?? []).filter((m) => m.$["android:name"] !== "android.app.shortcuts"), { $: { "android:name": "android.app.shortcuts", "android:resource": "@xml/shortcuts" } }];
    return c;
  });
  return withDangerousMod(config, ["android", (c) => {
    const dir = path.join(c.modRequest.platformProjectRoot, "app/src/main/res/xml");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "shortcuts.xml"), shortcutsXml(c.scheme, c.android.package));
    return c;
  }]);
};

module.exports = (config) => android(ios(config));
module.exports.commandsSwift = commandsSwift;
