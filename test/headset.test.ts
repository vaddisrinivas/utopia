// Headsets (ADR 0056): the manifest an Android headset (Galaxy XR, Quest) needs to list and open the phone app as a window.
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const { headsetManifest } = createRequire(import.meta.url)("../plugins/headset.js") as { headsetManifest: (m: unknown) => { manifest: Record<string, any> } };
const manifest = () => ({ manifest: { application: [{ $: {}, activity: [{ $: { "android:name": ".MainActivity" }, "intent-filter": [{ action: [{ $: { "android:name": "android.intent.action.MAIN" } }], category: [{ $: { "android:name": "android.intent.category.LAUNCHER" } }] }] }] }] } });

describe("the headset manifest", () => {
  it("needs no headset hardware, names the Quests it is built for, and sizes the window", () => {
    const m = headsetManifest(manifest()).manifest;
    const feat = (n: string) => m["uses-feature"].find((f: any) => f.$["android:name"] === n)?.$["android:required"];
    expect(feat("android.software.xr.api.spatial")).toBe("false");
    expect(feat("android.hardware.vr.headtracking")).toBe("false");
    expect(m.application[0]["meta-data"][0].$["android:value"]).toBe("quest2|questpro|quest3|quest3s");
    expect(m.application[0].activity[0].layout[0].$).toEqual({ "android:defaultWidth": "1024dp", "android:defaultHeight": "640dp" });
  });
  it("is the same when run twice", () => {
    expect(headsetManifest(headsetManifest(manifest()))).toEqual(headsetManifest(manifest()));
  });
});
