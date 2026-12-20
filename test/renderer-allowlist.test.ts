// ADR 0079: src/renderer holds generic primitives only (text input with caret/selection/IME, virtualised list, drag and drop, clipboard, math/rich-text runs, rich editor, focus, gesture, media, AR/3D).
// A file for one app's feature (Notion, Notes, the demo player, Workspace…) belongs in the app's JSON or in packages/ or src/shell, never here. Adding a renderer file means adding it to ALLOWED below, with a reason in review.
import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ALLOWED = new Set([
  "AppView.tsx",
  "Collection.tsx",
  "ExplainSheet.tsx",
  "GameView.tsx",
  "Guard.tsx",
  "MotionBox.tsx",
  "SkiaDraw.tsx",
  "Surface.tsx",
  "Tilt.tsx",
  "TimeGrid.tsx",
  "pads.tsx",
  "Timeline.tsx",
  "animate.tsx",
  "appKeys.tsx",
  "Replay.tsx", // generic scripted-step player over any app (ghost pointer, taps, typing, captions); the track is data (ADR 0070)
  "ar.tsx",
  "arNative.tsx",
  "asof.ts",
  "emptyStats.ts", // one pure check: a stat row of only zero figures shows nothing (R86)
  "basicCatalog.tsx",
  "bigList.tsx",
  "blocks.ts",
  "board.tsx",
  "embed.tsx", // one generic Embed: an app, a view of it, or a widget, in its own runtime (ADR 0079)
  "gridlayout.tsx", // generic cells on a 4/8/12 column grid with select and drag; Home is JSON on it (ADR 0079)
  "capabilities.gen.ts",
  "cells.tsx", // property cells for the database views
  "chartScale.ts",
  "chrome.tsx",
  "clipboard.ts",
  "dnd.tsx",
  "docPage.tsx",
  "draw.tsx",
  "dtcg.ts",
  "emojiGlyphs.ts",
  "form.tsx", // the add/edit form layout every generated app shares
  "frame.tsx", // Frame: runs a block of JSON components over a small model of the host data (the database page is one, ADR 0079)
  "game.tsx",
  "glyph.tsx",
  "glyphNames.ts",
  "gridEdit.tsx",
  "ime.ts",
  "kit.tsx",
  "layout.ts",
  "look.tsx",
  "math.tsx",
  "menus.ts",
  "money.ts",
  "motion.ts",
  "panel.tsx",
  "paste.ts",
  "plot3d.tsx",
  "reorder.tsx",
  "richEditor.tsx",
  "lazyEditor.tsx", // the block editor on first use (P1)
  "richtext.tsx",
  "runs.tsx", // rich-text runs (read-only A2UI catalog blocks: public catalog, stay until a catalog change)
  "scene3dBar.tsx",
  "shellFrames.tsx",
  "suggest.tsx",
  "sysApp.tsx",
  "theme.ts",
  "thumb3d.tsx",
  "tree.tsx",
  "trial.ts",
  "trialStore.ts",
  "tvFocus.ts",
  "tvRoot.tsx",
  "ui.tsx",
  "utopiaCatalog.tsx",
  "views.tsx", // the read-only A2UI catalog blocks and database views (public catalog, stay for now)
  "webview.web.tsx",
  "week.ts",
  "when.ts",
  "windows.ts"
]);
const APP_NAMED = /notion|notes?(?![a-z])|^note[A-Z]|demo|workspace|journal|habit|fitness|food|contacts?(?![a-z])|^tasks?(?![a-z])/i;

describe("src/renderer", () => {
  const files = readdirSync("src/renderer");
  it("holds no Notion- or app-named file", () => {
    expect(files.filter((f) => APP_NAMED.test(f))).toEqual([]);
  });
  it("holds only the allowed files", () => {
    expect(files.filter((f) => !ALLOWED.has(f))).toEqual([]);
    expect([...ALLOWED].filter((f) => !files.includes(f))).toEqual([]);
  });
});
