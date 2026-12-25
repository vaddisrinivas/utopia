// The Android manifest a build gets has the exact action and category a tag is delivered with (Expo's own intentFilters prefixes them).
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const { nfcFilter } = createRequire(import.meta.url)("../plugins/nfc.js") as { nfcFilter: (m: unknown, scheme: string) => Manifest };
type Manifest = { manifest: { application: { activity: { $: Record<string, string>; "intent-filter"?: Record<string, { $: Record<string, string> }[]>[] }[] }[] } };

describe("plugins/nfc.js", () => {
  it("writes one NDEF_DISCOVERED filter for utopia://run links on the main activity, and keeps the others", () => {
    const other = { action: [{ $: { "android:name": "android.intent.action.MAIN" } }] };
    const manifest: Manifest = { manifest: { application: [{ activity: [{ $: { "android:name": ".MainActivity" }, "intent-filter": [other] }] }] } };
    nfcFilter(nfcFilter(manifest, "utopia"), "utopia");
    expect(manifest.manifest.application[0].activity[0]["intent-filter"]).toEqual([other, {
      action: [{ $: { "android:name": "android.nfc.action.NDEF_DISCOVERED" } }],
      category: [{ $: { "android:name": "android.intent.category.DEFAULT" } }],
      data: [{ $: { "android:scheme": "utopia", "android:host": "run" } }],
    }]);
  });
});
