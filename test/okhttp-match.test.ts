// SceneView brings OkHttp 5 (through Fuel). React Native asks for okhttp-urlconnection 4.x, whose cookie jar calls okhttp3.internal.Util,
// which 5 removed: every HTTP request then ends the Android release app. The two must stay on one major.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("the AR module pins okhttp-urlconnection to the OkHttp major SceneView brings", () => {
  const gradle = readFileSync("modules/utopia-ar/android/build.gradle", "utf8");
  if (!gradle.includes("io.github.sceneview:")) return;
  expect(gradle).toMatch(/implementation 'com\.squareup\.okhttp3:okhttp-urlconnection:5\./);
});

it("the Android smoke check fails when the app is no longer in front", () => {
  expect(readFileSync("scripts/native-smoke.sh", "utf8")).toContain("the app is not in front");
});
