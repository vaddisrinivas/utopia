// Home-screen widget picker previews on Android (WID3). expo-widgets writes res/xml/<widget>.xml with no preview, so the picker shows a blank icon.
// This adds `android:previewLayout` (API 31+; older pickers keep the icon) to every appwidget-provider and one static card layout.
// Register AFTER "expo-widgets" in app.json plugins.
const { withDangerousMod } = require("expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

const LAYOUT = "utopia_widget_preview";
const layoutXml = `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android" android:layout_width="match_parent" android:layout_height="match_parent" android:orientation="vertical" android:padding="12dp" android:background="@android:color/system_neutral1_50">
  <TextView android:layout_width="match_parent" android:layout_height="wrap_content" android:text="Utopia" android:textSize="14sp" android:textStyle="bold" android:textColor="@android:color/system_neutral1_900" />
  <TextView android:layout_width="match_parent" android:layout_height="wrap_content" android:text="6 glasses" android:textSize="22sp" android:textColor="@android:color/system_accent1_600" />
</LinearLayout>
`;

/** Adds the preview attribute to a provider file's text; a file that is not a provider, or has one already, comes back unchanged. */
const withPreview = (xml) => (!/<appwidget-provider/.test(xml) || /android:previewLayout=/.test(xml) ? xml : xml.replace(/<appwidget-provider/, `<appwidget-provider android:previewLayout="@layout/${LAYOUT}"`));

const patch = (res) => {
  const xmlDir = path.join(res, "xml");
  if (!fs.existsSync(xmlDir)) return 0;
  let n = 0;
  for (const f of fs.readdirSync(xmlDir).filter((x) => x.endsWith(".xml"))) {
    const p = path.join(xmlDir, f), t = fs.readFileSync(p, "utf8"), u = withPreview(t);
    if (u !== t) { fs.writeFileSync(p, u); n++; }
  }
  if (n) { fs.mkdirSync(path.join(res, "layout"), { recursive: true }); fs.writeFileSync(path.join(res, "layout", `${LAYOUT}.xml`), layoutXml); }
  return n;
};

module.exports = (config) => withDangerousMod(config, ["android", (c) => { patch(path.join(c.modRequest.platformProjectRoot, "app/src/main/res")); return c; }]);
module.exports.withPreview = withPreview;
module.exports.patch = patch;
